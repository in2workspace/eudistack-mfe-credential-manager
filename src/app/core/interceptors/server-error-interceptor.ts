import { DialogComponent } from 'src/app/shared/components/dialog/dialog-component/dialog.component';
import { inject, Injectable } from '@angular/core';
import { HttpInterceptor, HttpRequest, HttpHandler, HttpEvent, HttpErrorResponse } from '@angular/common/http';
import { catchError, Observable, throwError } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { DialogWrapperService } from 'src/app/shared/components/dialog/dialog-wrapper/dialog-wrapper.service';
import { TenantService } from '../services/tenant.service';
import { API_PATH } from '../constants/api-paths.constants';

@Injectable()
export class ServeErrorInterceptor implements HttpInterceptor {
  private readonly dialog = inject(DialogWrapperService);
  private readonly translate = inject(TranslateService);
  private readonly tenantService = inject(TenantService);

  public intercept(
    request: HttpRequest<unknown>,
    next: HttpHandler
  ): Observable<HttpEvent<unknown>> {
    return next.handle(request).pipe(
      catchError((error: HttpErrorResponse) => {
        // ignore IAM endpoint; its errors are handled in a lower level
        const iamUrl = this.tenantService.iamUrl();
        if (iamUrl && request.url.startsWith(iamUrl)) {
          this.logHandledSilentlyError(error);
          return throwError(() => error);
        }

        // Static assets never justify a dialog. Every one of them is fetched by code that
        // owns a fallback for its absence — the theme, the translations, the tenant
        // custom-domain map, the issuance UI policy — so a missing or not-yet-published file
        // degrades where it is read, on its own terms. Surfacing it here would put a bare
        // "not found" in front of a user who did nothing and can do nothing about it, on
        // every page load, while the screen behind it works.
        if (this.isStaticAsset(request.url)) {
          this.logHandledSilentlyError(error);
          return throwError(() => error);
        }

        // The credential catalog screen (EUD-72) renders its own error states —
        // forbidden/not-configured/generic-with-retry — for every failure shape this
        // endpoint can return, deliberately (see CredentialCatalogComponent). A blocking
        // modal here would sit on top of that screen and hide its "Reintentar" action,
        // which is exactly the failure this bug report describes: a dead-end dialog with
        // only "Cerrar" instead of a recoverable, in-context error.
        if (this.isCredentialCatalogEndpoint(request.url)) {
          this.logHandledSilentlyError(error);
          return throwError(() => error);
        }
        // The attestation section reads the attestation catalogue only for its search identifiers: without them
        // it offers no search by identifier and keeps the rest (design EUD-303 AD-7), so a failure is not an error
        // for the person. Logged like the query API: status and problem type only, never the answer (SEC-23).
        if (this.isAttestationCatalogRead(request)) {
          this.logIssuanceQueryError(error);
          return throwError(() => error);
        }
        // The attestation list (GET /api/v1/issuances) and its search (POST /api/v1/issuances/search) show the
        // message of every answer of the query API above the table (design EUD-303 AD-4); a dialog on top would
        // hide it. The search body carries personal data, so it never reaches the console.
        // The detail panel shows the message of its read (GET /api/v1/issuances/<id>) and of withdraw and archive
        // (PATCH on the same route) itself, and closes the confirmation dialog first (design EUD-303 AD-4, AD-5).
        if (this.isIssuanceListRead(request) || this.isIssuanceSearch(request) || this.isIssuanceItemCall(request)) {
          this.logIssuanceQueryError(error);
          return throwError(() => error);
        }
        // The issuance submit (POST /api/v1/issuances) owns its failure UX: CredentialIssuanceService
        // opens the "could not create" dialog with the business reason when the Issuer gives one
        // (I-03). Answering here too would put a generic "forbidden"/"unknown" text in front of it --
        // the very message the bug report complained about.
        if (this.isIssuanceSubmit(request)) {
          this.logHandledSilentlyError(error);
          return throwError(() => error);
        }

        // The revocation (POST /api/v1/issuances/<id>/revocation) shows its own message for every problem
        // type the API answers (EUD-371); a generic dialog on top would put two windows in front of the operator.
        if (this.isRevocationSubmit(request)) {
          this.logHandledSilentlyError(error);
          return throwError(() => error);
        }

        // The credential offer refresh screen renders its own outcome for every failure —
        // including functional ones such as credential_offer_gone — so a generic
        // "unknown error" dialog on top of it would contradict the in-page message.
        if (this.isCredentialOfferRefreshEndpoint(request.url)) {
          this.logHandledSilentlyError(error);
          return throwError(() => error);
        }
        // The audit section (EUD-293) renders its own message for every error the API answers,
        // rate limiting included, so a dialog on top would hide it.
        if (this.isAuditEndpoint(request.url)) {
          this.logAuditError(error);
          return throwError(() => error);
        }
        let errorMessage: string;
        if (error.error instanceof ErrorEvent) {
          errorMessage = `Error: ${error.error.message}`;
        } else {
          errorMessage = this.getServerErrorMessage(error);
        }
        const translatedMessage = this.translate.instant(errorMessage);
        this.dialog.openErrorInfoDialog(DialogComponent, translatedMessage);

        return throwError(() => error);
      })
    );
  }

  /**
   * Whether the request targets a static asset rather than an API.
   *
   * Covers the three shapes in use: absolute paths under the shared tenant prefix
   * (`/assets/tenants/issuance-ui.json`), paths relative to this app's base href
   * (`assets/i18n/es.json`, resolved as `/issuer/assets/...`), and fully qualified URLs. The
   * segment boundaries keep it from matching an API path that merely contains the word.
   */
  private isStaticAsset(url: string): boolean {
    const path = /^https?:\/\//.test(url) ? new URL(url).pathname : url;
    return /(^|\/)assets\//.test(path);
  }

  private isCredentialCatalogEndpoint(url: string): boolean {
    const path = /^https?:\/\//.test(url) ? new URL(url).pathname : url;
    return path.endsWith(API_PATH.CREDENTIAL_CATALOG);
  }

  private isAttestationCatalogRead(request: HttpRequest<unknown>): boolean {
    if (request.method !== 'GET') return false;
    const path = /^https?:\/\//.test(request.url) ? new URL(request.url).pathname : request.url;
    return path.endsWith(API_PATH.ATTESTATION_CATALOG);
  }

  private isIssuanceListRead(request: HttpRequest<unknown>): boolean {
    if (request.method !== 'GET') return false;
    const path = /^https?:\/\//.test(request.url) ? new URL(request.url).pathname : request.url;
    return path.endsWith(API_PATH.PROCEDURES);
  }

  private isIssuanceItemCall(request: HttpRequest<unknown>): boolean {
    if (request.method !== 'GET' && request.method !== 'PATCH') return false;
    const path = /^https?:\/\//.test(request.url) ? new URL(request.url).pathname : request.url;
    return new RegExp(`${API_PATH.PROCEDURES}/[^/]+$`).test(path);
  }

  private isIssuanceSearch(request: HttpRequest<unknown>): boolean {
    if (request.method !== 'POST') return false;
    const path = /^https?:\/\//.test(request.url) ? new URL(request.url).pathname : request.url;
    return path.endsWith(API_PATH.ISSUANCE_SEARCH);
  }

  private isIssuanceSubmit(request: HttpRequest<unknown>): boolean {
    if (request.method !== 'POST') return false;
    const path = /^https?:\/\//.test(request.url) ? new URL(request.url).pathname : request.url;
    return path.endsWith(API_PATH.PROCEDURES);
  }

  private isRevocationSubmit(request: HttpRequest<unknown>): boolean {
    if (request.method !== 'POST') return false;
    const path = /^https?:\/\//.test(request.url) ? new URL(request.url).pathname : request.url;
    return new RegExp(`${API_PATH.PROCEDURES}/[^/]+/revocation$`).test(path);
  }

  private isCredentialOfferRefreshEndpoint(url: string): boolean {
    const path = /^https?:\/\//.test(url) ? new URL(url).pathname : url;
    return path.includes(`${API_PATH.CREDENTIAL_OFFER_REFRESH}/`);
  }

  private isAuditEndpoint(url: string): boolean {
    const path = /^https?:\/\//.test(url) ? new URL(url).pathname : url;
    return path.startsWith(`${API_PATH.AUDIT_BASE}/`);
  }

  private getServerErrorMessage(error: HttpErrorResponse): string {
    switch (error.status) {
      case 404:
        return 'error.not_found';
      case 401:
        return 'error.unauthorized';
      case 403:
        return 'error.forbidden';
      case 500:
        return 'error.internal_server';
      default:
        return 'error.unknown_error';
    }
  }

  /**
   * The audit API's errors can carry the tenant, the organization or the actor, and the request its period and
   * its cursor, so only the status and the problem type reach the console.
   */
  private logAuditError(error: HttpErrorResponse): void {
    const type: unknown = error.error?.type;
    console.error('Handled silently (audit API):', error.status, typeof type === 'string' ? type : undefined);
  }

  /**
   * A query of the attestation section can carry personal data in its answer, and a search in its body, so only
   * the status and the problem type reach the console.
   */
  private logIssuanceQueryError(error: HttpErrorResponse): void {
    const type: unknown = error.error?.type;
    console.error('Handled silently (query API):', error.status, typeof type === 'string' ? type : undefined);
  }

  private logHandledSilentlyError(error: Error): void{
    console.error('Handled silently:');
    console.error(error);
  }
}
