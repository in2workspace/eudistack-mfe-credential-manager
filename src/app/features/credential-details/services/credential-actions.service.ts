import { DialogComponent } from 'src/app/shared/components/dialog/dialog-component/dialog.component';
import { inject, Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { MatDialog } from '@angular/material/dialog';
import { catchError, filter, map, Observable, of, ReplaySubject, Subject, take, tap } from 'rxjs';
import { CredentialProcedureService } from 'src/app/core/services/credential-procedure.service';
import { DialogWrapperService } from 'src/app/shared/components/dialog/dialog-wrapper/dialog-wrapper.service';
import { DialogData } from 'src/app/shared/components/dialog/dialog-data';
import {
  RevokeCredentialDialogComponent,
  RevokeCredentialDialogData,
  RevokeCredentialDialogResult
} from '../components/revoke-credential-dialog/revoke-credential-dialog.component';
import {
  IssuanceAction,
  IssuanceMessage,
  issuanceActionSuccessKey,
  toIssuanceMessage,
} from 'src/app/features/credential-management/helpers/issuance-query-error.helpers';

/** Panel class of the confirmation and success dialogs below (see styles/ng-material/_dialog.scss). */
const ACTION_DIALOG_STYLE = 'credential-action-dialog';

/** How a confirmed withdraw or archive ended. Nothing is emitted when the person cancels. */
export interface IssuanceActionOutcome {
  action: IssuanceAction;
  /** The API accepted the action (204). */
  accepted: boolean;
  /** What the panel says: the success message of §5, or the translated rejection. */
  message: IssuanceMessage;
}

/** The i18n keys of the confirmation dialog of each action (wireframes, «Confirmar»). */
const CONFIRMATION_KEYS: Record<IssuanceAction, string> = {
  withdraw: 'credentialDetails.withdrawCredentialConfirm',
  archive: 'credentialDetails.archiveCredentialConfirm',
};

@Injectable({
  providedIn: 'root'
})
export class CredentialActionsService {

  /**
   * Emits once a revocation has actually hit the backend. Consumers that stay mounted across it — the list
   * behind the credential-details drawer — use it to refresh.
   */
  public readonly actionCompleted$ = new Subject<void>();

  /**
   * Emits the issuance id once its revocation was accepted, or the API said it was already revoked.
   * A revocation leaves the drawer open, so the one that shows that attestation reads its detail again to
   * show it as Revoked.
   */
  public readonly credentialRevoked$ = new Subject<string>();

  /**
   * Emits the issuance id once a withdraw or archive may have changed the process: accepted, or rejected
   * because it had already changed (design EUD-303 AD-5). The list asks its first page again when the panel
   * closes.
   */
  public readonly issuanceChanged$ = new Subject<string>();

  private readonly credentialProcedureService = inject(CredentialProcedureService);
  private readonly dialog = inject(DialogWrapperService);
  private readonly matDialog = inject(MatDialog);
  private readonly translate = inject(TranslateService);

  // REVOKE CREDENTIAL

  public openRevokeCredentialDialog(issuanceId: string): void {
    const data: RevokeCredentialDialogData = {
      submit: (reason) => this.credentialProcedureService.revokeCredential(issuanceId, reason)
    };

    this.matDialog
      .open<RevokeCredentialDialogComponent, RevokeCredentialDialogData, RevokeCredentialDialogResult>(
        RevokeCredentialDialogComponent,
        { data, autoFocus: false, panelClass: ['dialog-custom', ACTION_DIALOG_STYLE] }
      )
      .afterClosed()
      .pipe(
        take(1),
        filter((result): result is RevokeCredentialDialogResult => !!result)
      )
      .subscribe(result => {
        this.credentialRevoked$.next(issuanceId);
        this.actionCompleted$.next();
        this.showRevocationResult(result);
      });
  }

  // WITHDRAW AND ARCHIVE (PRD EUD-303 FR-07 to FR-10)

  /** Asks for confirmation and withdraws the process. Emits how it ended once, or completes empty when cancelled. */
  public openWithdrawCredentialDialog(issuanceId: string): Observable<IssuanceActionOutcome> {
    return this.confirmAndRun('withdraw', issuanceId, () => this.credentialProcedureService.withdrawCredential(issuanceId));
  }

  /** Asks for confirmation and archives the process. Emits how it ended once, or completes empty when cancelled. */
  public openArchiveCredentialDialog(issuanceId: string): Observable<IssuanceActionOutcome> {
    return this.confirmAndRun('archive', issuanceId, () => this.credentialProcedureService.archiveCredential(issuanceId));
  }

  /**
   * Opens the confirmation dialog and, once confirmed, sends the action. The dialog accepts the confirmation
   * once and cannot be closed while the action runs (FR-09). Accepted or not, the dialog then closes and the
   * outcome goes to the panel, which shows its message (FR-10): the error is turned into an outcome here, so
   * the dialog never stays without a way out.
   */
  private confirmAndRun(action: IssuanceAction, issuanceId: string, send: () => Observable<void>): Observable<IssuanceActionOutcome> {
    const outcome$ = new ReplaySubject<IssuanceActionOutcome>(1);
    const keys = CONFIRMATION_KEYS[action];
    const dialogData: DialogData = {
      title: this.translate.instant(`${keys}.title`),
      message: this.translate.instant(`${keys}.message`),
      confirmationLabel: this.translate.instant(`${keys}.confirm`),
      style: ACTION_DIALOG_STYLE,
      confirmationType: 'async',
      status: 'default'
    };

    const run = (): Observable<IssuanceActionOutcome> => send().pipe(
      map((): IssuanceActionOutcome => ({
        action,
        accepted: true,
        message: { key: issuanceActionSuccessKey(action), sessionExpired: false, refreshDetail: true, noResults: false },
      })),
      catchError(error => of<IssuanceActionOutcome>({ action, accepted: false, message: toIssuanceMessage(action, error) })),
      take(1),
      tap(outcome => {
        if (outcome.message.refreshDetail) {
          this.issuanceChanged$.next(issuanceId);
        }
        outcome$.next(outcome);
      })
    );

    this.dialog
      .openDialogWithCallback(DialogComponent, dialogData, run)
      .afterClosed()
      .pipe(take(1))
      .subscribe(() => outcome$.complete());

    return outcome$.asObservable();
  }

  private showRevocationResult(result: RevokeCredentialDialogResult): void {
    const messageKey = result === 'alreadyRevoked'
      ? 'credentialDetails.revokeCredentialSuccess.alreadyRevoked'
      : 'credentialDetails.revokeCredentialSuccess.message';
    const dialogData: DialogData = {
      title: this.translate.instant('credentialDetails.revokeCredentialSuccess.title'),
      message: this.translate.instant(messageKey),
      style: ACTION_DIALOG_STYLE,
      confirmationType: 'none',
      status: 'default'
    };
    this.dialog.openDialog(DialogComponent, dialogData);
  }
}
