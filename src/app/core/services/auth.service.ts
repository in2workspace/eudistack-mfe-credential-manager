import { computed, inject, Injectable, Signal, WritableSignal, signal, DestroyRef } from '@angular/core';
import { EventTypes, LoginResponse, OidcSecurityService, PublicEventsService, ValidationResult } from 'angular-auth-oidc-client';
import { BehaviorSubject, Observable, throwError } from 'rxjs';
import { catchError, filter, finalize, take, tap } from 'rxjs/operators';
import { TranslateService } from '@ngx-translate/core';
import { MatDialogRef } from '@angular/material/dialog';
import { UserDataAuthenticationResponse } from "../models/dto/user-data-authentication-response.dto";
import { Power, EmployeeMandator } from "../models/entity/lear-credential";
import { RoleType } from '../models/enums/auth-rol-type.enum';
import { IAM_POST_LOGIN_ROUTE, PUBLIC_ROUTE_PREFIXES } from '../constants/iam.constants';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router } from '@angular/router';
import { DialogWrapperService } from 'src/app/shared/components/dialog/dialog-wrapper/dialog-wrapper.service';
import { DialogComponent } from 'src/app/shared/components/dialog/dialog-component/dialog.component';
import { MeService } from './me.service';
import { MeResponse } from '../models/dto/me-response.dto';
import { TenantService } from './tenant.service';
import { ThemeService } from './theme.service';

const AUDIT_READ_POWER_TYPES = new Set(['organization', 'domain']);

@Injectable({
  providedIn: 'root'
})
export class AuthService{
  private readonly isAuthenticatedSubject = new BehaviorSubject<boolean>(false);
  public isAuthenticated$ = this.isAuthenticatedSubject.asObservable();
  /**
   * Emits true once the initial checkAuth$() has resolved (success, failure,
   * or error) at least once. Guards/policies that need to distinguish
   * "auth state not known yet" from "confirmed authenticated but lacking
   * powers" must wait on this before evaluating hasPower()/isSysAdmin() —
   * otherwise they race the SSO-reuse redirect and show a false Access
   * Denied dialog while checkAuth$() is still in flight.
   */
  private readonly authCheckCompleteSubject = new BehaviorSubject<boolean>(false);
  public authCheckComplete$ = this.authCheckCompleteSubject.asObservable();
  private readonly userDataSubject = new BehaviorSubject<UserDataAuthenticationResponse |null>(null);
  private readonly tokenSubject = new BehaviorSubject<string>('');
  private readonly mandatorSubject = new BehaviorSubject<EmployeeMandator | null>(null);
  private readonly mandateeEmailSubject = new BehaviorSubject<string>('');
  private readonly nameSubject = new BehaviorSubject<string>('');
  /**
   * Single source of truth for the caller's role. `null` means "the backend has
   * not answered yet" — a state that must stay distinguishable from LEAR, since
   * `GET /api/v1/me` only lands one round trip after bootstrap.
   *
   * Writable (and public) so specs can drive it, mirroring how `roleType` used
   * to be exposed. Production code writes it only from `refreshRoleFromBackend()`.
   */
  public readonly resolvedRole: WritableSignal<RoleType | null> = signal(null);

  /**
   * The role as UI code consumes it. Collapses "not resolved yet" into LEAR,
   * which is the safe default for deny-if-not-admin predicates
   * (`roleType() !== LEAR`): the gate stays shut until the backend says otherwise.
   *
   * Beware the reverse shape: deny-if-read-only predicates
   * (`roleType() !== SYSADMIN_READONLY`, e.g. `canWrite` in credential-management
   * and the catalog) read as *permissive* while unresolved. Those screens sit
   * behind guards today; anything new that needs the distinction must read
   * `resolvedRole()` and handle `null` explicitly.
   */
  public readonly roleType: Signal<RoleType> = computed(() => this.resolvedRole() ?? RoleType.LEAR);

  public readonly tenantType: WritableSignal<string> = signal('');
  public readonly isSysAdminRole: WritableSignal<boolean> = signal(false);
  public readonly organizationIdentifier: WritableSignal<string> = signal('');

  /**
   * Tenant feature flags from `GET /api/v1/me` (`tenantFeatures`, EUD-226).
   * `false` until `/me` answers — same fail-closed default as the rest of
   * the `/me`-derived state, so a guard evaluated before the round trip
   * denies rather than leaks a not-yet-enabled feature.
   */
  public readonly organizationContactEnabled: WritableSignal<boolean> = signal(false);

  /**
   * Created here rather than inside `resolveRole$()`: `toObservable` needs an
   * injection context, and field initializers run inside one. Same pattern as
   * `CredentialIssuanceService`.
   */
  private readonly resolvedRole$ = toObservable(this.resolvedRole);

  /** Dedupes concurrent `resolveRole$()` callers into a single `GET /api/v1/me`. */
  private roleFetchInFlight = false;

  /**
   * Powers claimed by the ID token. A signal, not a plain array, so predicates built
   * on it (`isSysAdmin()`, `canAccessSettings()`) can be wrapped in a `computed()` and
   * still update. Without that, a menu entry gated on `isSysAdmin()` could cache
   * `false` from the first change detection and never re-evaluate: the only other
   * dependency, `roleType()`, collapses "unresolved" to LEAR, so the null → LEAR
   * transition of a failed `GET /api/v1/me` is invisible to consumers.
   */
  private readonly userPowers: WritableSignal<Power[]> = signal([]);

  private readonly authEvents = inject(PublicEventsService);
  private readonly destroy$ = inject(DestroyRef);
  private readonly oidcSecurityService = inject(OidcSecurityService);
  private readonly router = inject(Router);
  private readonly dialog = inject(DialogWrapperService);
  private readonly translate = inject(TranslateService);
  private readonly meService = inject(MeService);
  private readonly tenantService = inject(TenantService);
  private readonly themeService = inject(ThemeService);
  private crossTenantDialogOpen = false;

  /**
   * Guards the one-shot silent SSO redirect (see trySilentSsoOnce): the
   * Verifier's frame-ancestors CSP blocks the iframe-based silent renew, so
   * the SSO check has to be a full-page redirect with prompt=none instead.
   * Cleared on logout() so a later visit can retry.
   */
  private static readonly SSO_SILENT_ATTEMPT_KEY = 'sso_silent_attempted';

  /**
   * Value of the `error` query param the Verifier redirects to
   * (`<loginPageUri>?error=session_expired`) when RP-Initiated Logout rejects
   * the request (e.g. a stale `id_token_hint`) instead of exposing its raw
   * error response. See `consumeSessionExpiredRedirect()`.
   */
  private static readonly SESSION_EXPIRED_ERROR = 'session_expired';

  /**
   * Set by the `NewAuthenticationResult` handler when the auth library itself
   * rejects a token on the login callback: bad signature / audience / nonce,
   * or — the common one — an id_token whose `iat` is further from now than
   * `maxIdTokenIatOffsetAllowedInSeconds` allows (a device or IdP clock out of
   * sync). `checkAuth$()` reads it in the same synchronous turn to (a) show the
   * user *why* sign-in failed instead of a silent bounce to /home, and (b) skip
   * the one-shot `prompt=none` retry, which would only mint another token that
   * fails the very same check.
   */
  private tokenValidationError: ValidationResult | null = null;

  /**
   * `NewAuthenticationResult` values that are not real failures and must never
   * raise feedback: `Ok` (valid), `NotSet` (nothing was evaluated) and
   * `LoginRequired` — the expected reply to the one-shot silent SSO probe
   * (see `trySilentSsoOnce`), which `checkAuth$()` already treats as a normal
   * "not authenticated" state.
   */
  private static readonly BENIGN_VALIDATION_RESULTS: readonly ValidationResult[] = [
    ValidationResult.Ok,
    ValidationResult.NotSet,
    ValidationResult.LoginRequired,
  ];

  public constructor() {
    this.subscribeToAuthEvents();
    this.checkAuth$().subscribe();
  }

  public subscribeToAuthEvents(): void {
    this.authEvents.registerForEvents()
      .pipe(
        takeUntilDestroyed(this.destroy$),
        filter((e) =>
          [
            EventTypes.SilentRenewStarted,
            EventTypes.SilentRenewFailed,
            EventTypes.IdTokenExpired,
            EventTypes.TokenExpired,
            EventTypes.NewAuthenticationResult
          ].includes(e.type)
        )
      )
      .subscribe((event) => {
        const isOffline = !navigator.onLine;

        switch (event.type) {
          case EventTypes.SilentRenewStarted:
            break;

          // before this happens, the library cleans up the local auth data
          case EventTypes.SilentRenewFailed:
            if (isOffline) {
              console.error('Silent token refresh failed: offline mode', event);

              const onlineHandler = () => {
                this.checkAuth$().subscribe(
                  {
                    next: ({ isAuthenticated }) => {
                      if (isAuthenticated) {
                        // reauthenticated successfully after reconnect
                      } else {
                        console.error('User still not authenticated after reconnect, logging out');
                        this.notifySessionExpired().afterClosed().pipe(take(1)).subscribe(() => this.authorize());
                      }
                    },
                    error: (err) => {
                      console.error('Error while reauthenticating after reconnect:', err);
                      this.notifySessionExpired().afterClosed().pipe(take(1)).subscribe(() => this.authorize());
                    },
                    complete: () => {
                      globalThis.removeEventListener('online', onlineHandler);
                    }
                  });

              };

              globalThis.addEventListener('online', onlineHandler);

            } else {
              console.error('Silent token refresh failed: online mode, proceeding to logout', event);
              this.notifySessionExpired().afterClosed().pipe(take(1)).subscribe(() => this.authorize());
            }
            break;

          case EventTypes.IdTokenExpired:
          case EventTypes.TokenExpired:
            console.error('Session expired at: ' + Date.now(), event);
            break;

          case EventTypes.NewAuthenticationResult: {
            // Fired both on success and on failure. We only care about a failed,
            // non-silent result here — a rejected token from the login callback
            // (e.g. `iat` clock skew -> MaxOffsetExpired). Silent-renew failures
            // already route through SilentRenewFailed -> authorize().
            const result = event.value as {
              isAuthenticated?: boolean;
              validationResult?: ValidationResult;
              isRenewProcess?: boolean;
            } | undefined;
            if (result?.isAuthenticated === false && !result.isRenewProcess) {
              this.recordTokenValidationError(result.validationResult);
            }
            break;
          }
        }
      });
  }

  public checkAuth$(): Observable<LoginResponse> {
    // trySilentSsoOnce() fires an authorize(prompt=none) redirect, but that redirect is
    // asynchronous (PKCE code_challenge generation uses Web Crypto) — window.location doesn't
    // navigate away synchronously. If this call actually launched that redirect, guards must
    // keep waiting on authCheckComplete$ instead of evaluating powers against the still-empty
    // userPowers of this soon-to-be-abandoned page load (that used to show a false "Access
    // Denied" + logout() race against the pending SSO redirect).
    let silentSsoRedirectPending = false;
    return this.oidcSecurityService.checkAuth().pipe(
      take(1),
      tap(({ isAuthenticated, userData }) => {
        if (isAuthenticated) {
          this.handleAuthenticatedCheck(userData);
        } else {
          silentSsoRedirectPending = this.handleUnauthenticatedCheck();
        }
      }),
    catchError((err:Error)=>{
      console.error('Checking authentication: error in initial authentication.');
      return throwError(()=>err);
    }),
    finalize(() => {
      if (!silentSsoRedirectPending) {
        this.authCheckCompleteSubject.next(true);
      }
    }));
  }

  private handleAuthenticatedCheck(userData: UserDataAuthenticationResponse): void {
    this.userPowers.set(this.extractPowersFromClaims(userData));
    if (!this.isAuthorizedForCurrentTenant()) {
      console.error('Checking authentication: session scoped to a different tenant.');
      this.rejectCrossTenantSession();
      return;
    }

    this.isAuthenticatedSubject.next(true);
    this.userDataSubject.next(userData);
    this.handleUserAuthentication(userData);
    this.refreshRoleFromBackend();

    if (this.isOnLandingRoute()) {
      void this.router.navigate([IAM_POST_LOGIN_ROUTE]);
    }
  }

  /**
   * True on the app root or /home. Reads `location.pathname` for the same reason as
   * isOnPublicRoute(): at bootstrap `router.url` is still '/', which used to send a reload of
   * any protected URL (e.g. the credential list with its details drawer open) to the list.
   */
  private isOnLandingRoute(): boolean {
    let basePath = new URL(document.baseURI).pathname;
    while (basePath.endsWith('/')) basePath = basePath.slice(0, -1);
    let path = globalThis.location.pathname;
    if (basePath && (path === basePath || path.startsWith(`${basePath}/`))) path = path.slice(basePath.length);
    path ||= '/';
    return path === '/' || path === '/home' || path.startsWith('/home/');
  }

  /**
   * Returns true when a silent-SSO redirect was actually launched, so checkAuth$()'s
   * finalize() knows to keep authCheckComplete$ pending instead of flipping it before the
   * async `prompt=none` navigation actually leaves the page (see the comment on
   * `silentSsoRedirectPending` at the top of checkAuth$()).
   */
  private handleUnauthenticatedCheck(): boolean {
    this.isAuthenticatedSubject.next(false);

    const validationError = this.tokenValidationError;
    this.tokenValidationError = null;

    if (validationError) {
      // The auth library rejected the token itself (commonly `iat` clock
      // skew -> MaxOffsetExpired). A silent prompt=none retry would fail
      // the same way, so land on /home and tell the user why instead of
      // redirecting there in silence. Navigate first so the dialog is not
      // painted over a protected view that is about to unmount (same
      // reasoning as rejectCrossTenantSession).
      console.error('Checking authentication: token rejected by the auth library:', validationError);
      if (!this.isOnPublicRoute()) {
        this.router.navigate(['/home'])
          .catch(navErr => console.error('Checking authentication: navigation to /home failed:', navErr))
          .finally(() => this.notifyTokenValidationFailure(validationError));
      }
      return false;
    }

    console.error('Checking authentication: not authenticated.');
    // consumeSessionExpiredRedirect() short-circuits trySilentSsoOnce() on
    // purpose: the user just attempted an explicit logout and the Verifier
    // rejected it (stale id_token_hint) — the Verifier's own SSO session may
    // still be active, and an automatic prompt=none re-authentication here
    // would silently undo the logout the user just asked for.
    if (this.consumeSessionExpiredRedirect() || this.isOnPublicRoute()) {
      return false;
    }
    return this.trySilentSsoOnce();
  }

  /**
   * True when the current browser location is one of the public routes that
   * must stay reachable without a session (see PUBLIC_ROUTE_PREFIXES).
   *
   * Reads `location.pathname` rather than `router.url` on purpose: this runs
   * from the constructor's checkAuth$() at bootstrap, before the Angular
   * router has resolved the initial navigation, so `router.url` is not yet
   * reliable. `pathname` includes any shell / deployment path prefix (e.g.
   * `/issuer/...` in the Portal Console), so PUBLIC_ROUTE_PREFIXES lists both
   * the app-relative and the `/issuer`-prefixed variants and the match is anchored with `startsWith`.
   */
  private isOnPublicRoute(): boolean {
    const path = globalThis.location.pathname;
    return PUBLIC_ROUTE_PREFIXES.some((prefix) => path.startsWith(prefix));
  }

  /**
   * Silently asks the Verifier, via a full-page redirect with prompt=none,
   * whether an SSO session already exists (e.g. one created moments earlier
   * on another tenant app sharing the same rootDomain cookie). Runs at most
   * once per browser session: on return, checkAuth$() either finds a valid
   * session (isAuthenticated=true) or the Verifier replies with
   * error=login_required/interaction_required, which checkAuth$() already
   * treats as a normal "not authenticated" state without surfacing an
   * error dialog, falling back to the regular QR login shown on /home.
   */
  /**
   * Returns true when this call actually launched the redirect (so the caller knows a
   * navigation is pending), false when it was a no-op (already attempted this session).
   */
  private trySilentSsoOnce(): boolean {
    if (sessionStorage.getItem(AuthService.SSO_SILENT_ATTEMPT_KEY)) {
      return false;
    }
    sessionStorage.setItem(AuthService.SSO_SILENT_ATTEMPT_KEY, 'true');
    this.oidcSecurityService.authorize(undefined, { customParams: { prompt: 'none' } });
    return true;
  }

  private recordTokenValidationError(result: ValidationResult | undefined): void {
    if (!result || AuthService.BENIGN_VALIDATION_RESULTS.includes(result)) {
      return;
    }
    this.tokenValidationError = result;
  }

  private notifyTokenValidationFailure(result: ValidationResult): void {
    const messageKey = result === ValidationResult.MaxOffsetExpired
      ? 'error.auth.clockSkew'
      : 'error.auth.tokenRejected';
    const title = this.translate.instant('error.auth.title');
    const message = this.translate.instant(messageKey);
    this.dialog.openErrorInfoDialog(DialogComponent, message, title);
  }

  /**
   * Surfaces a dialog before every `authorize()` redirect triggered by
   * SilentRenewFailed, so a dead session ends with an explanation instead of
   * silently bouncing the user to the Verifier's login page. Returns the
   * dialog ref so callers can defer `authorize()` until the user has actually
   * seen it — `authorize()` navigates the whole page, which would otherwise
   * cut the dialog off before it's readable (same reasoning as
   * `rejectCrossTenantSession`).
   */
  private notifySessionExpired(): MatDialogRef<DialogComponent> {
    const title = this.translate.instant('error.auth.title');
    const message = this.translate.instant('error.auth.sessionExpired');
    return this.dialog.openErrorInfoDialog(DialogComponent, message, title);
  }

  /**
   * Fetches the authoritative role from the Issuer (`GET /api/v1/me`) and
   * resolves `resolvedRole`. The backend recognizes the role from the caller's
   * powers (EUD-253), so this is the single source of truth. UI components read `roleType()`; guards use `resolveRole$()`.
   *
   * A failed call still *resolves* (to LEAR): "we asked and could not tell" is a
   * final answer, otherwise `resolveRole$()` would hang and block navigation.
   */
  private refreshRoleFromBackend(): void {
    this.roleFetchInFlight = true;
    this.meService.fetchMe().pipe(
      take(1),
      finalize(() => { this.roleFetchInFlight = false; })
    ).subscribe({
      next: (me) => {
        this.tenantType.set(me.tenantType);
        this.isSysAdminRole.set(me.role === 'SYSADMIN');
        this.organizationIdentifier.set(me.organizationIdentifier);
        this.organizationContactEnabled.set(me.tenantFeatures?.organizationContactEnabled ?? false);
        // Set last: resolving the role is what wakes up resolveRole$() subscribers,
        // and they must not observe a half-populated session.
        this.resolvedRole.set(this.mapRoleToFrontend(me));
      },
      error: (err) => {
        console.error('Failed to resolve role from backend; defaulting to LEAR', err);
        this.tenantType.set('simple');
        this.resolvedRole.set(RoleType.LEAR);
        this.isSysAdminRole.set(false);
        this.organizationIdentifier.set('');
        this.organizationContactEnabled.set(false);
      }
    });
  }

  /**
   * The backend's verdict on the current user's role, awaited once.
   *
   * Guards must use this instead of reading `roleType()`: that signal reports
   * LEAR until `GET /api/v1/me` answers, so a synchronous read at navigation
   * time would deny access to every administrator who happens to arrive first.
   *
   * Triggers the fetch if nothing has yet (a guard can run before bootstrap's
   * `checkAuth$()` got there) and dedupes against an in-flight call. Emits
   * asynchronously even when the role is already known: `toObservable` is
   * effect-backed, so specs must await a tick rather than expect a sync value.
   */
  public resolveRole$(): Observable<RoleType> {
    if (this.resolvedRole() === null && !this.roleFetchInFlight) {
      this.refreshRoleFromBackend();
    }
    return this.resolvedRole$.pipe(
      filter((role): role is RoleType => role !== null),
      take(1)
    );
  }

  private mapRoleToFrontend(me: MeResponse): RoleType {
    if (me.role === 'SYSADMIN') {
      return me.readOnly ? RoleType.SYSADMIN_READONLY : RoleType.TENANT_ADMIN;
    }
    if (me.role === 'TENANT_ADMIN') {
      return RoleType.TENANT_ADMIN;
    }
    return RoleType.LEAR;
  }

  private isAuthorizedForCurrentTenant(): boolean {
    return this.isSysAdmin() || this.hasPower('Onboarding', 'Execute', this.themeService.tenantDomain);
  }

  /**
   * Surfaces the existing "Access Denied" dialog used by accessLevel guards,
   * then logs the user out once they dismiss it. Guards against concurrent
   * invocations from checkAuth$ and handleLoginCallback.
   *
   * Navigates to `/home` first so the dialog is not shown on top of the
   * protected dashboard (the OIDC library navigates to postLoginRoute as
   * soon as the silent checkAuth reports a valid session, before our gate
   * can react).
   */
  private rejectCrossTenantSession(): void {
    if (this.crossTenantDialogOpen) return;
    this.crossTenantDialogOpen = true;

    this.isAuthenticatedSubject.next(false);
    this.userDataSubject.next(null);
    this.tokenSubject.next('');
    this.userPowers.set([]);
    this.resetSessionRoleState();

    void this.router.navigate(['/home']).finally(() => {
      const title = this.translate.instant('error.policy.title');
      const message = this.translate.instant('error.policy.message');
      const dialogRef = this.dialog.openErrorInfoDialog(DialogComponent, message, title);
      dialogRef.afterClosed().pipe(take(1)).subscribe(() => {
        this.crossTenantDialogOpen = false;
        this.logout();
      });
    });
  }


  /**
   * Triggers RP-Initiated Logout (OIDC) against the Verifier's end_session_endpoint
   * so the SSO session is actually terminated server-side (EUDISTACK-551 Single Logout).
   * logoffLocal() alone only clears this tab's tokens and never reaches the Verifier,
   * leaving the SSO session ACTIVE for every other app/tab sharing it.
   *
   * Local state (subjects, sessionStorage) is only cleared in the error fallback:
   * angular-auth-oidc-client stores its tokens in sessionStorage and reads the
   * id_token from there to build the id_token_hint for the redirect, so clearing
   * it beforehand would leave logoff() with nothing to send and no navigation
   * would ever happen — the tab would look logged in until a manual reload.
   */
  public logout(): void {
    this.oidcSecurityService.logoff().subscribe({
      error: (err) => {
        console.error('RP-Initiated Logout failed, falling back to local navigation', err);
        this.resetLocalAuthState();
        this.router.navigate(['/home'])
          .catch(navErr => console.error('RP-Initiated Logout fallback: navigation to /home failed', navErr));
      }
    });
  }

  /**
   * Tears down every piece of local session state: the auth subjects, the
   * role/tenant state and `sessionStorage` (where angular-auth-oidc-client
   * keeps its own PKCE/token artifacts). Shared by the two paths that reach
   * this point without a working RP-Initiated Logout round trip: logout()'s
   * local-library-failure fallback, and consumeSessionExpiredRedirect() below
   * (the Verifier rejected the logout request itself).
   */
  private resetLocalAuthState(): void {
    this.isAuthenticatedSubject.next(false);
    this.userDataSubject.next(null);
    this.tokenSubject.next('');
    this.mandatorSubject.next(null);
    this.mandateeEmailSubject.next('');
    this.nameSubject.next('');
    this.userPowers.set([]);
    this.resetSessionRoleState();
    sessionStorage.clear();
  }

  /**
   * Detects a landing from the Verifier's OIDC logout failure redirect
   * (`<loginPageUri>?error=session_expired`, added when `id_token_hint` was
   * stale/expired instead of exposing the raw OAuth2 error response) and, if
   * present, clears any leftover local session state and surfaces a guiding
   * message instead of leaving the user on an inconsistent screen.
   *
   * Reads `location.search` directly rather than `ActivatedRoute`/`router.url`,
   * for the same reason as `isOnPublicRoute()`: this runs from checkAuth$() at
   * bootstrap, before the Angular router has resolved the initial navigation.
   *
   * Returns true when it handled such a redirect, so the caller can skip the
   * silent-SSO retry (see the comment at its call site).
   */
  private consumeSessionExpiredRedirect(): boolean {
    const params = new URLSearchParams(globalThis.location.search);
    if (params.get('error') !== AuthService.SESSION_EXPIRED_ERROR) {
      return false;
    }

    this.resetLocalAuthState();
    this.stripSessionExpiredParamAfterInitialNavigation();
    this.showSessionExpiredDialog();

    return true;
  }

  /**
   * Waits for the Router's first `NavigationEnd` before touching the URL bar. `app.routes.ts`
   * redirects `''` to `home`, and Angular preserves query params across that redirect by
   * default — so stripping `error=session_expired` before that initial navigation settles gets
   * silently overwritten once it completes, and a page refresh lands right back on the same
   * query param, re-showing the dialog. `router.navigated` is `false` until the very first
   * navigation resolves; once it's `true`, nothing else will touch the URL on its own, so it's
   * safe to strip immediately.
   */
  private stripSessionExpiredParamAfterInitialNavigation(): void {
    if (this.router.navigated) {
      this.stripSessionExpiredParam();
      return;
    }
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      take(1)
    ).subscribe(() => this.stripSessionExpiredParam());
  }

  /**
   * Removes `error=session_expired` from the URL bar after handling it, so a
   * page refresh does not re-clear the (by then legitimate) session or
   * re-show the dialog.
   */
  private stripSessionExpiredParam(): void {
    const params = new URLSearchParams(globalThis.location.search);
    params.delete('error');
    const query = params.toString();
    globalThis.history.replaceState(null, '', globalThis.location.pathname + (query ? `?${query}` : ''));
  }

  /**
   * `translate.instant()` returns the raw key instead of the translation until the i18n JSON
   * (fetched over HTTP by `TranslateHttpLoader`) has finished loading — a race this call
   * reliably loses, since it runs from `checkAuth$()` at bootstrap. `get()` waits for it.
   */
  private showSessionExpiredDialog(): void {
    this.translate.get(['error.sessionExpired.title', 'error.sessionExpired.message'])
      .subscribe((translations) => {
        this.dialog.openErrorInfoDialog(
          DialogComponent,
          translations['error.sessionExpired.message'],
          translations['error.sessionExpired.title']
        );
      });
  }

  /**
   * Back to "unknown", not to LEAR: a second login in the same tab must re-ask
   * the backend instead of inheriting the previous session's verdict. The same
   * applies to the rest of the `/me`-derived state — it is only meaningful
   * together with the role, so it is torn down as one unit.
   */
  private resetSessionRoleState(): void {
    this.resolvedRole.set(null);
    this.roleFetchInFlight = false;
    this.isSysAdminRole.set(false);
    this.organizationIdentifier.set('');
    this.organizationContactEnabled.set(false);
  }

  public authorize(){
    this.oidcSecurityService.authorize();
  }

  private handleUserAuthentication(userData: UserDataAuthenticationResponse): void {
    try {
      // Unwrap mandate wrapper if present (SD-JWT with nested disclosures)
      this.unwrapMandate(userData);

      if (userData.mandator && userData.mandatee) {
        this.handleFlatClaimsLogin(userData);
      } else {
        console.error('Missing mandatee or mandator claims in ID Token.');
      }
    } catch (error) {
      console.error(error);
    }
  }

  private unwrapMandate(userData: any): void {
    if (userData.mandate && typeof userData.mandate === 'object') {
      if (!userData.mandatee && userData.mandate.mandatee) {
        userData.mandatee = userData.mandate.mandatee;
      }
      if (!userData.mandator && userData.mandate.mandator) {
        userData.mandator = userData.mandate.mandator;
      }
      if (!userData.power && userData.mandate.power) {
        userData.power = userData.mandate.power;
      }
    }
  }

  // Future work: certificate-based login
  private handleCertificateLogin(userData: UserDataAuthenticationResponse): void {
    const certData = this.extractDataFromCertificate(userData);
    this.mandatorSubject.next(certData);
    this.nameSubject.next(certData.commonName);
  }

  private extractDataFromCertificate(userData: UserDataAuthenticationResponse): EmployeeMandator {
    return {
        id: userData.id,
        organizationIdentifier: userData.organizationIdentifier,
        organization: userData.organization,
        commonName: userData.name,
        email: userData?.email ?? '',
        serialNumber: userData?.serial_number ?? '',
        country: userData.country
      }
  }

  private handleFlatClaimsLogin(userData: UserDataAuthenticationResponse): void {
    const mandator: EmployeeMandator = {
      id: userData.mandator!.id,
      organizationIdentifier: userData.mandator!.organizationIdentifier,
      organization: userData.mandator!.organization,
      commonName: userData.mandator!.commonName,
      email: userData.mandator!.email,
      serialNumber: userData.mandator!.serialNumber,
      country: userData.mandator!.country
    };
    this.mandatorSubject.next(mandator);

    const email = userData.mandatee!.email ?? '';
    const name = (userData.mandatee!.firstName ?? '') + ' ' + (userData.mandatee!.lastName ?? '');
    this.mandateeEmailSubject.next(email);
    this.nameSubject.next(name.trim());
    this.userPowers.set(this.extractPowersFromClaims(userData));
  }

  public hasPower(tmfFunction: string, tmfAction: string, tmfDomain?: string): boolean {
    return this.userPowers().some((power: Power) => {
      if (power.function !== tmfFunction) return false;
      const action = power.action;
      const actionMatches = action === tmfAction || (Array.isArray(action) && action.includes(tmfAction));
      if (!actionMatches) return false;
      if (tmfDomain === undefined) return true;
      return typeof power.domain === 'string' && power.domain.toLowerCase() === tmfDomain.toLowerCase();
    });
  }

  public isSysAdmin(): boolean {
    return this.userPowers().some((p: Power) =>
      p.type === 'organization' && p.domain === 'EUDISTACK'
      && p.function === 'System'
      && (p.action === 'Administration' || (Array.isArray(p.action) && p.action.includes('Administration')))
    );
  }

  /**
   * The single predicate behind everything that gates `/settings`: `settingsGuard`
   * (via `PoliciesService.checkSettingsPolicy`), the navbar entry
   * (`NavbarComponent.canSeeSettings`) and the Settings sidenav
   * (`SettingsComponent.canSeeCatalog`). Extracted so those three can no longer
   * drift apart — a menu wider than the guard is what greeted tenant admins with
   * an Access Denied dialog (EUD-72 §2.3/§7.2), and a menu narrower than it hid
   * Settings from a SysAdmin whose `/me` call had failed.
   *
   * Two sources, deliberately: `roleType()` is the backend's verdict
   * (`GET /api/v1/me`) and the one the Issuer API agrees with, while
   * `isSysAdmin()` reads the ID-token powers. The second clause is redundant
   * whenever `/me` answers — the backend maps SYSADMIN to TENANT_ADMIN or
   * SYSADMIN_READONLY, neither of which is LEAR — so it only fires when `/me`
   * failed or contradicts the token, where it is the platform SysAdmin's
   * escape hatch. Passing it still does not imply the API will accept the
   * caller; screens keep their own 403 state.
   *
   * Reports false while the role is unresolved (`roleType()` collapses null to
   * LEAR) unless the token already proves SysAdmin, so the gate stays shut until
   * the backend answers. Both reads are signal-backed, so wrapping this in a
   * `computed()` is enough for a menu entry to appear on its own — and it has to
   * be `userPowers` that carries the second one (see its declaration), because
   * the null → LEAR transition of a failed `/me` never changes `roleType()`.
   */
  public canAccessSettings(): boolean {
    return this.roleType() !== RoleType.LEAR || this.isSysAdmin();
  }

  /**
   * Gates the audit section (EUD-293): `Audit · Read` of type `organization` or `domain` for this
   * tenant, or the platform `System · Administration` power. Read from the ID-token powers, like
   * `isSysAdmin()`, so a `computed()` menu entry follows it. What the caller then sees is decided
   * by the audit API, never here. `hasPower` cannot serve: it ignores the power type.
   */
  public canAccessAudit(): boolean {
    const tenant = this.themeService.tenantDomain.toLowerCase();
    return this.isSysAdmin() || (tenant !== '' && this.userPowers().some((p: Power) =>
      AUDIT_READ_POWER_TYPES.has(p.type)
      && p.function === 'Audit'
      && this.includesAction(p, 'Read')
      && typeof p.domain === 'string' && p.domain.toLowerCase() === tenant
    ));
  }

  private includesAction(power: Power, action: string): boolean {
    return power.action === action || (Array.isArray(power.action) && power.action.includes(action));
  }

  /**
   * Resolved role for the current tenant. Source of truth: backend
   * `GET /api/v1/me` (see `refreshRoleFromBackend`). Reads from the
   * `roleType` signal — no local fallback to `environment.admin_organization_id`.
   */
  public getUserRole(): RoleType {
    return this.roleType();
  }

  public hasAdminOrganizationIdentifier(): boolean {
    const role = this.roleType();
    return role === RoleType.TENANT_ADMIN || role === RoleType.SYSADMIN_READONLY;
  }

  /**
   * Gates the organization contact feature for the current tenant (EUD-226,
   * AC-04). Sourced from `GET /api/v1/me` `tenantFeatures.organizationContactEnabled`.
   * `false` until `/me` answers, matching the fail-closed default of
   * `organizationContactEnabled`.
   */
  public canAccessOrganizationContact(): boolean {
    return this.organizationContactEnabled();
  }

  /**
   * Write capability for organization contact management (EUD-226, AC-03,
   * EC-04): denied only for Caso A, the multi-org tenant admin
   * (`SYSADMIN_READONLY`, read-only per srs.md §3.1). Same predicate already
   * used for `canWrite` in `CredentialCatalogComponent` and
   * `CredentialManagementComponent` — kept consistent rather than
   * reintroducing a parallel Caso A check.
   */
  public canWriteOrganizationContact(): boolean {
    return this.roleType() !== RoleType.SYSADMIN_READONLY;
  }

  public getMandator(): Observable<EmployeeMandator | null> {
    return this.mandatorSubject.asObservable();
  }

  //todo maybe rename (i.e. getPlainMandator), since "Raw" is being used for unnormalized VC/fields
  public extractRawMandator(): EmployeeMandator | null {
    return this.mandatorSubject.getValue();
  }

  public login(): void {
    this.oidcSecurityService.authorize();
  }

  public handleLoginCallback(): void {
    this.oidcSecurityService.checkAuth()
      .pipe(take(1))
      .subscribe(({ isAuthenticated, userData, accessToken }) => {
        if (isAuthenticated) {
          this.userPowers.set(this.extractPowersFromClaims(userData));
          if (!this.isAuthorizedForCurrentTenant()) {
            this.rejectCrossTenantSession();
            return;
          }

          this.isAuthenticatedSubject.next(true);
          this.userDataSubject.next(userData);
          this.tokenSubject.next(accessToken);
          this.refreshRoleFromBackend();
        }
      });
  }

  public isLoggedIn(): Observable<boolean> {
    return this.isAuthenticated$;
  }

  public getUserData(): Observable<UserDataAuthenticationResponse | null> {
    return this.userDataSubject.asObservable();
  }

  public getMandateeEmail(): string {
    return this.mandateeEmailSubject.getValue();
  }

  public getToken(): Observable<string> {
    return this.tokenSubject.asObservable();
  }

  public getName(): Observable<string> {
    return this.nameSubject.asObservable()
  }

  private extractPowersFromClaims(userData: UserDataAuthenticationResponse): Power[] {
    try {
      return (userData.power as Power[]) ?? [];
    } catch {
      return [];
    }
  }

}
