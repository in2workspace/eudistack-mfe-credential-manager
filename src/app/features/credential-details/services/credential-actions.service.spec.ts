import { DialogComponent } from './../../../shared/components/dialog/dialog-component/dialog.component';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Observable, Subject, throwError } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { TranslateService } from '@ngx-translate/core';
import { CredentialActionsService } from './credential-actions.service';
import {
  RevokeCredentialDialogComponent,
  RevokeCredentialDialogData,
  RevokeCredentialDialogResult
} from '../components/revoke-credential-dialog/revoke-credential-dialog.component';
import { CredentialProcedureService } from 'src/app/core/services/credential-procedure.service';
import { DialogWrapperService } from 'src/app/shared/components/dialog/dialog-wrapper/dialog-wrapper.service';

describe('CredentialActionsService', () => {
  let service: CredentialActionsService;
  let mockCredentialProcedure: Partial<CredentialProcedureService>;
  let mockDialog: Partial<DialogWrapperService>;
  let mockMatDialog: { open: jest.Mock };
  let revokeDialogClosed$: Subject<RevokeCredentialDialogResult | undefined>;
  let mockRouter: Partial<Router>;
  let mockTranslate: Partial<TranslateService>;
  let consoleErrorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockCredentialProcedure = {
      revokeCredential: jest.fn().mockReturnValue(of(void 0)),
      archiveCredential: jest.fn().mockReturnValue(of(void 0)),
      withdrawCredential: jest.fn().mockReturnValue(of(void 0)),
    };

    const afterClosedSpy = jest.fn().mockReturnValue(of(true));
    mockDialog = {
      openDialogWithCallback: jest.fn(),
      openDialog: jest.fn().mockReturnValue({ afterClosed: afterClosedSpy }),
    };

    revokeDialogClosed$ = new Subject<RevokeCredentialDialogResult | undefined>();
    mockMatDialog = {
      open: jest.fn().mockReturnValue({ afterClosed: () => revokeDialogClosed$.asObservable() }),
    };

    mockRouter = {
      navigate: jest.fn().mockResolvedValue(true),
    };

    mockTranslate = {
      instant: jest.fn().mockImplementation((key: string) => key),
    };

    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    TestBed.configureTestingModule({
      providers: [
        CredentialActionsService,
        { provide: CredentialProcedureService, useValue: mockCredentialProcedure },
        { provide: DialogWrapperService, useValue: mockDialog },
        { provide: MatDialog, useValue: mockMatDialog },
        { provide: Router, useValue: mockRouter },
        { provide: TranslateService, useValue: mockTranslate },
      ],
    });

    service = TestBed.inject(CredentialActionsService);
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('openRevokeCredentialDialog', () => {
    const issuanceId = '3f2b8c1e-0a52-4d0e-9b7a-0a1b2c3d4e5f';

    function openedData(): RevokeCredentialDialogData {
      return mockMatDialog.open.mock.calls[0][1].data;
    }

    it('opens its own dialog, not the generic confirmation, with the action dialog look', () => {
      service.openRevokeCredentialDialog(issuanceId);

      expect(mockMatDialog.open).toHaveBeenCalledTimes(1);
      const [component, config] = mockMatDialog.open.mock.calls[0];
      expect(component).toBe(RevokeCredentialDialogComponent);
      expect(config.panelClass).toEqual(['dialog-custom', 'credential-action-dialog']);
      expect(mockDialog.openDialogWithCallback).not.toHaveBeenCalled();
    });

    it('does not ask the API until the dialog submits', () => {
      service.openRevokeCredentialDialog(issuanceId);

      expect(mockCredentialProcedure.revokeCredential).not.toHaveBeenCalled();
    });

    it('submits the reason of the operator for that issuance', done => {
      service.openRevokeCredentialDialog(issuanceId);

      openedData().submit('Holder left the organization').subscribe(() => {
        expect(mockCredentialProcedure.revokeCredential).toHaveBeenCalledWith(issuanceId, 'Holder left the organization');
        done();
      });
    });

    it('hands the API error to the dialog untouched', done => {
      const problem = new Error('409 Conflict');
      (mockCredentialProcedure.revokeCredential as jest.Mock).mockReturnValue(new Observable(obs => obs.error(problem)));
      service.openRevokeCredentialDialog(issuanceId);

      openedData().submit('reason').subscribe({
        next: () => fail('should have errored'),
        error: (err: Error) => {
          expect(err).toBe(problem);
          done();
        },
      });
    });

    it('on an accepted revocation: tells the drawer and the list, shows the success message and stays where it is', () => {
      const revoked: string[] = [];
      const completed = jest.fn();
      service.credentialRevoked$.subscribe(id => revoked.push(id));
      service.actionCompleted$.subscribe(completed);
      service.openRevokeCredentialDialog(issuanceId);

      revokeDialogClosed$.next('revoked');

      expect(revoked).toEqual([issuanceId]);
      expect(completed).toHaveBeenCalledTimes(1);
      expect(mockDialog.openDialog).toHaveBeenCalledWith(
        DialogComponent,
        expect.objectContaining({
          title: 'credentialDetails.revokeCredentialSuccess.title',
          message: 'credentialDetails.revokeCredentialSuccess.message',
          style: 'credential-action-dialog',
          confirmationType: 'none',
          status: 'default',
        })
      );
      expect(mockRouter.navigate).not.toHaveBeenCalled();
    });

    it('when it was already revoked: refreshes the same way and shows the already revoked message', () => {
      const revoked: string[] = [];
      service.credentialRevoked$.subscribe(id => revoked.push(id));
      service.openRevokeCredentialDialog(issuanceId);

      revokeDialogClosed$.next('alreadyRevoked');

      expect(revoked).toEqual([issuanceId]);
      expect(mockDialog.openDialog).toHaveBeenCalledWith(
        DialogComponent,
        expect.objectContaining({ message: 'credentialDetails.revokeCredentialSuccess.alreadyRevoked' })
      );
      expect(mockRouter.navigate).not.toHaveBeenCalled();
    });

    it('when the dialog is cancelled or closed: changes nothing and requests nothing', () => {
      const revoked = jest.fn();
      const completed = jest.fn();
      service.credentialRevoked$.subscribe(revoked);
      service.actionCompleted$.subscribe(completed);
      service.openRevokeCredentialDialog(issuanceId);

      revokeDialogClosed$.next(undefined);

      expect(revoked).not.toHaveBeenCalled();
      expect(completed).not.toHaveBeenCalled();
      expect(mockDialog.openDialog).not.toHaveBeenCalled();
      expect(mockCredentialProcedure.revokeCredential).not.toHaveBeenCalled();
      expect(mockRouter.navigate).not.toHaveBeenCalled();
    });
  });

  describe.each([
    ['withdraw', (id: string) => service.openWithdrawCredentialDialog(id), 'withdrawCredential'],
    ['archive', (id: string) => service.openArchiveCredentialDialog(id), 'archiveCredential'],
  ] as const)('%s (PRD EUD-303 FR-07 to FR-10)', (action, openDialog, apiMethod) => {
    const issuanceId = '3f1c2a9e-7b4d-4e2a-9c1f-5d6e7f8a9b0c';
    let dialogClosed$: Subject<unknown>;

    const callback = (): (() => Observable<unknown>) => (mockDialog.openDialogWithCallback as jest.Mock).mock.calls[0][2];

    beforeEach(() => {
      dialogClosed$ = new Subject<unknown>();
      (mockDialog.openDialogWithCallback as jest.Mock).mockReturnValue({ afterClosed: () => dialogClosed$.asObservable() });
      (mockCredentialProcedure[apiMethod] as jest.Mock).mockReturnValue(of(void 0));
    });

    it('asks for confirmation with the texts of the wireframes and the action confirmation look', () => {
      openDialog(issuanceId).subscribe();

      const [component, dialogData] = (mockDialog.openDialogWithCallback as jest.Mock).mock.calls[0];
      expect(component).toBe(DialogComponent);
      expect(dialogData.title).toBe(`credentialDetails.${action}CredentialConfirm.title`);
      expect(dialogData.message).toBe(`credentialDetails.${action}CredentialConfirm.message`);
      expect(dialogData.confirmationLabel).toBe(`credentialDetails.${action}CredentialConfirm.confirm`);
      expect(dialogData.cancelLabel).toBeUndefined(); // the shared "Cancel"
      expect(dialogData.style).toBe('credential-action-dialog');
      expect(dialogData.confirmationType).toBe('async');
      // An 'error' status would paint the confirm button red (mat-warn).
      expect(dialogData.status).toBe('default');
    });

    it('sends nothing until the person confirms, and nothing when the dialog is cancelled (FR-08)', () => {
      const outcomes: unknown[] = [];
      let completed = false;
      openDialog(issuanceId).subscribe({ next: outcome => outcomes.push(outcome), complete: () => (completed = true) });

      dialogClosed$.next(false);

      expect(mockCredentialProcedure[apiMethod]).not.toHaveBeenCalled();
      expect(outcomes).toEqual([]);
      expect(completed).toBe(true);
    });

    it('gives the success message of §5 once the API accepts, and says the process changed', () => {
      const outcomes: unknown[] = [];
      const changed: string[] = [];
      service.issuanceChanged$.subscribe(id => changed.push(id));
      openDialog(issuanceId).subscribe(outcome => outcomes.push(outcome));

      callback()().subscribe();

      expect(mockCredentialProcedure[apiMethod]).toHaveBeenCalledWith(issuanceId);
      expect(outcomes).toEqual([{
        action,
        accepted: true,
        message: {
          key: `credentialManagement.messages.actions.${action === 'withdraw' ? 'withdrawn' : 'archived'}`,
          sessionExpired: false, refreshDetail: true, noResults: false,
        },
      }]);
      expect(changed).toEqual([issuanceId]);
    });

    it('opens no success dialog and does not go back to the list (AD-5)', () => {
      openDialog(issuanceId).subscribe();

      callback()().subscribe();

      expect(mockDialog.openDialog).not.toHaveBeenCalled();
      expect(mockRouter.navigate).not.toHaveBeenCalled();
    });

    it('turns a rejection into its message instead of an error, so the dialog can close (ES-01)', () => {
      (mockCredentialProcedure[apiMethod] as jest.Mock).mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 403, error: { type: 'insufficient_permission' } }))
      );
      const outcomes: { accepted: boolean; message: { key: string } }[] = [];
      const changed = jest.fn();
      service.issuanceChanged$.subscribe(changed);
      openDialog(issuanceId).subscribe(outcome => outcomes.push(outcome));

      let failed = false;
      callback()().subscribe({ error: () => (failed = true) });

      expect(failed).toBe(false);
      expect(outcomes[0].accepted).toBe(false);
      expect(outcomes[0].message.key).toBe('credentialManagement.messages.actions.forbidden');
      expect(changed).not.toHaveBeenCalled();
    });

    it('says the process changed when it was already done by someone else (AC-10)', () => {
      (mockCredentialProcedure[apiMethod] as jest.Mock).mockReturnValue(
        throwError(() => new HttpErrorResponse({ status: 409, error: { type: 'already_archived' } }))
      );
      const changed: string[] = [];
      service.issuanceChanged$.subscribe(id => changed.push(id));
      openDialog(issuanceId).subscribe();

      callback()().subscribe();

      expect(changed).toEqual([issuanceId]);
    });
  });

  // FR-09 and ES-01 through the real confirmation dialog wrapper: a double click sends one request, and a
  // failed action closes the dialog instead of leaving it without a way out.
  describe('with the real confirmation dialog', () => {
    let confirm$: Subject<boolean>;
    let closed$: Subject<unknown>;
    let dialogRef: { componentInstance: object; afterClosed: () => Observable<unknown>; close: jest.Mock; disableClose: boolean };
    let archive: jest.Mock;

    beforeEach(() => {
      TestBed.resetTestingModule();
      confirm$ = new Subject<boolean>();
      closed$ = new Subject<unknown>();
      dialogRef = {
        componentInstance: { afterConfirm$: () => confirm$.asObservable(), updateData: jest.fn() },
        afterClosed: () => closed$.asObservable(),
        close: jest.fn(() => { closed$.next(undefined); closed$.complete(); }),
        disableClose: false,
      };
      archive = jest.fn();
      TestBed.configureTestingModule({
        providers: [
          CredentialActionsService,
          DialogWrapperService,
          { provide: CredentialProcedureService, useValue: { archiveCredential: archive } },
          { provide: MatDialog, useValue: { open: jest.fn().mockReturnValue(dialogRef), openDialogs: [] } },
          { provide: TranslateService, useValue: { instant: (key: string) => key } },
        ],
      });
      service = TestBed.inject(CredentialActionsService);
    });

    it('sends a single request when confirm is pressed twice (FR-09, NFR-3)', () => {
      const response$ = new Subject<void>();
      archive.mockReturnValue(response$);
      service.openArchiveCredentialDialog('issuance-1').subscribe();

      confirm$.next(true);
      expect(dialogRef.disableClose).toBe(true);
      confirm$.next(true);

      expect(archive).toHaveBeenCalledTimes(1);
      response$.next();
      response$.complete();
      expect(dialogRef.close).toHaveBeenCalled();
    });

    it('closes the dialog when the action fails, and the message goes to the panel (ES-01)', () => {
      archive.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 500, error: { type: 'internal_error' } })));
      const outcomes: { message: { key: string } }[] = [];
      service.openArchiveCredentialDialog('issuance-1').subscribe(outcome => outcomes.push(outcome));

      confirm$.next(true);

      expect(dialogRef.close).toHaveBeenCalled();
      expect(outcomes.map(outcome => outcome.message.key)).toEqual(['credentialManagement.messages.actions.generic']);
    });
  });
});
