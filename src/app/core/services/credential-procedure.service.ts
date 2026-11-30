import { DialogComponent } from 'src/app/shared/components/dialog/dialog-component/dialog.component';
import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from 'src/environments/environment';
import { CredentialOfferResponse } from '../models/dto/credential-offer-response.dto';
import { DialogWrapperService } from "../../shared/components/dialog/dialog-wrapper/dialog-wrapper.service";
import { TranslateService } from "@ngx-translate/core";
import { Router } from "@angular/router";
import { IssuanceLEARCredentialRequestDto, IssuanceResponseDto } from '../models/dto/lear-credential-issuance-request.dto';
import { API_PATH } from '../constants/api-paths.constants';
import { TenantService } from './tenant.service';

@Injectable({
  providedIn: 'root'
})
export class CredentialProcedureService {

  private readonly http = inject(HttpClient);
  private readonly tenantService = inject(TenantService);
  private readonly dialog = inject(DialogWrapperService);
  private readonly translate = inject(TranslateService);
  private readonly router = inject(Router);

  private get organizationProcedures() { return `${this.tenantService.serverUrl}${API_PATH.PROCEDURES}`; }
  private get saveCredential() { return `${this.tenantService.serverUrl}${API_PATH.SAVE_CREDENTIAL}`; }
  private get credentialOfferUrl() { return `${this.tenantService.serverUrl}${API_PATH.CREDENTIAL_OFFER}`; }

  public createProcedure(procedureRequest: IssuanceLEARCredentialRequestDto): Observable<IssuanceResponseDto> {
    const headers = new HttpHeaders({
      'X-Idempotency-Key': crypto.randomUUID()
    });
    return this.http.post<IssuanceResponseDto>(this.saveCredential, procedureRequest, { headers }).pipe(
      catchError(this.handleError)
    );
  }

  // The errors reach the caller untouched: the revocation dialog translates the problem `type` itself.
  public revokeCredential(issuanceId: string, reason: string): Observable<void> {
    return this.http.post<void>(`${this.organizationProcedures}/${encodeURIComponent(issuanceId)}/revocation`, { reason });
  }

  // The errors of withdraw and archive reach the caller untouched: the detail panel translates the problem `type`
  // into its message (design EUD-303 AD-4).
  public withdrawCredential(procedureId: string): Observable<void> {
    return this.http.patch<void>(`${this.organizationProcedures}/${encodeURIComponent(procedureId)}`, { status: 'WITHDRAWN' });
  }

  public archiveCredential(procedureId: string): Observable<void> {
    return this.http.patch<void>(`${this.organizationProcedures}/${encodeURIComponent(procedureId)}`, { status: 'ARCHIVED' });
  }

  public getCredentialOfferByTransactionCode(transactionCode: string): Observable<CredentialOfferResponse> {
    console.error('Getting credential offer by transaction code: ' + transactionCode);
    return this.http.get<CredentialOfferResponse>(`${this.credentialOfferUrl}/transaction-code/${transactionCode}`).pipe(
      catchError(this.handleError),
      catchError(this.handleCredentialOfferError)
    );
  }

  public fetchCredentialOfferByCTransactionCode(cTransactionCode: string): Observable<CredentialOfferResponse> {
    console.error('Refreshing QR code: getting credential offer by c-transaction code: ' + cTransactionCode);
    return this.http.get<CredentialOfferResponse>(`${this.credentialOfferUrl}/c-transaction-code/${cTransactionCode}`).pipe(
      catchError(this.handleError),
      catchError(this.handleCredentialOfferError)
    );
  }

  public redirectToDashboard(): void{
    setTimeout(()=>{
      this.router.navigate(['/organization/credentials']);
    }, 0);
  }

  private readonly handleError = (error: HttpErrorResponse) => {
    let errorDetail: string;

    // RFC 7807 Problem Details format
    if (error.error && typeof error.error === 'object' && error.error.detail) {
      errorDetail = error.error.detail;
      if (error.error.violations?.length) {
        const violationMessages = error.error.violations
          .map((v: { field: string; message: string }) => `${v.field}: ${v.message}`)
          .join(', ');
        errorDetail += ` (${violationMessages})`;
      }
    } else if (error.error && typeof error.error === 'object' && error.error.message) {
      errorDetail = error.error.message;
    } else if (error.error && typeof error.error === 'string') {
      errorDetail = error.error;
    } else {
      errorDetail = error.message;
    }

    console.error('handleError -> status:', error.status, 'errorDetail:', errorDetail);

    if (error.status === 503 && errorDetail.includes('mail server')) {
      const errorMessage = this.translate.instant('error.serverMailError.message');
      const errorTitle = this.translate.instant('error.serverMailError.title');

      this.dialog.openErrorInfoDialog(DialogComponent, errorMessage, errorTitle);
      this.redirectToDashboard();
      return throwError(() => error);
    } else if (error.error instanceof ErrorEvent) {
      console.error(`Client-side error: ${errorDetail}`);
      return throwError(() => error);
    } else {
      const defaultErrorMessage = `Server-side error: ${error.status} ${errorDetail}`;
      console.error('Error response body:', defaultErrorMessage);
      return throwError(() => error);
    }
  }

  private readonly handleCredentialOfferError = (error: HttpErrorResponse): Observable<never> => {
    const errorStatus = error?.status ?? error?.error?.status ?? 0;
    let errorMessage = this.translate.instant("error.credentialOffer.unexpected");

    if (errorStatus === 404) {
      errorMessage = this.translate.instant("error.credentialOffer.not-found");
    } else if (errorStatus === 409) {
      errorMessage = this.translate.instant("error.credentialOffer.conflict");
    }

    this.dialog.openErrorInfoDialog(DialogComponent, errorMessage);
    setTimeout(()=>{
      this.router.navigate(['/home']);
    }, 0);

    return throwError(() => error);
  };

}
