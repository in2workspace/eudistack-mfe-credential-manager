import { inject, Injectable, signal } from '@angular/core';
import { exhaustMap, Subject, take, timer } from 'rxjs';
import { AuthService } from './auth.service';

/** Time the "session expired" message stays on screen before the sign-in starts (PRD EUD-303 §5). */
export const SESSION_EXPIRED_REDIRECT_MS = 3000;

/**
 * An expiry reported again this soon after an automatic sign-in is not an expiry (a JWKS outage, a wrong
 * audience): the portal stops redirecting and offers the sign-in as a button instead.
 */
export const SESSION_EXPIRED_LOOP_WINDOW_MS = 60_000;

/** Time of the last automatic sign-in. Holds only a timestamp. */
export const SESSION_EXPIRED_REDIRECT_KEY = 'session_expired_redirect_at';

/**
 * The one place the attestation section goes to sign in again when the API says the session expired (AC-16).
 *
 * The list and the detail panel both report it here, so a deep link with an expired token, or a detail read
 * again after an action, starts a single sign-in: two would each rewrite the PKCE and state of the other.
 * And when the API keeps answering 401 right after a sign-in, the redirect is not repeated: the message stays
 * with a "Iniciar sesión" button, instead of an endless round trip to the authorization server.
 */
@Injectable({ providedIn: 'root' })
export class SessionExpiryService {
  private readonly authService = inject(AuthService);
  private readonly expired$ = new Subject<void>();
  private readonly manualSignInSignal = signal(false);

  /** True when the expiry repeats right after an automatic sign-in: the screen offers the sign-in as a button. */
  public readonly manualSignIn = this.manualSignInSignal.asReadonly();

  public constructor() {
    this.expired$
      .pipe(exhaustMap(() => timer(SESSION_EXPIRED_REDIRECT_MS)), take(1))
      .subscribe(() => this.signIn());
  }

  /** The API answered that the session expired. */
  public expired(): void {
    if (this.manualSignIn()) return;
    if (this.redirectedRecently()) {
      this.manualSignInSignal.set(true);
      return;
    }
    this.expired$.next();
  }

  /** Goes to sign in, automatically after an expiry or from the button. */
  public signIn(): void {
    sessionStorage.setItem(SESSION_EXPIRED_REDIRECT_KEY, String(Date.now()));
    this.authService.login();
  }

  private redirectedRecently(): boolean {
    const last = Number(sessionStorage.getItem(SESSION_EXPIRED_REDIRECT_KEY));
    return !!last && Date.now() - last < SESSION_EXPIRED_LOOP_WINDOW_MS;
  }
}
