import { TestBed, ComponentFixture } from '@angular/core/testing';
import { signal, WritableSignal } from '@angular/core';
import { of, Subject } from 'rxjs';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { LoaderService } from 'src/app/shared/services/loader.service';
import { EvaluatedExtendedDetailsField } from 'src/app/core/models/entity/lear-credential-details';
import { IssuanceLifeCycleStatus } from 'src/app/core/models/dto/issuance-query.dto';
import { AuthService } from 'src/app/core/services/auth.service';
import { SessionExpiryService } from 'src/app/core/services/session-expiry.service';
import { RoleType } from 'src/app/core/models/enums/auth-rol-type.enum';
import { StatusClass } from 'src/app/core/models/entity/lear-credential-management';
import { CredentialDetailsService, CredentialFormatDisplay, DetailNotice, LoadedIssuanceDetail } from '../services/credential-details.service';
import { CredentialActionsService } from '../services/credential-actions.service';
import { CredentialDetailsDrawerComponent, CredentialDetailsDrawerData } from './credential-details-drawer.component';

describe('CredentialDetailsDrawerComponent', () => {
  let fixture: ComponentFixture<CredentialDetailsDrawerComponent>;
  let component: CredentialDetailsDrawerComponent;
  let dialogRef: { close: jest.Mock };
  let actionCompleted$: Subject<void>;

  let lifecycle$: WritableSignal<IssuanceLifeCycleStatus | undefined>;
  let credential$: WritableSignal<Record<string, unknown> | undefined>;
  let mainModel$: WritableSignal<EvaluatedExtendedDetailsField[] | undefined>;
  let sideModel$: WritableSignal<EvaluatedExtendedDetailsField[] | undefined>;
  let showSide$: WritableSignal<boolean>;
  let showRevoke$: WritableSignal<boolean>;
  let showWithdraw$: WritableSignal<boolean>;
  let showArchive$: WritableSignal<boolean>;

  let detailsService: Record<string, unknown>;
  let issuance$: WritableSignal<LoadedIssuanceDetail | undefined>;
  let notice$: WritableSignal<DetailNotice | null>;
  let loadError$: WritableSignal<unknown>;
  let authService: { roleType: WritableSignal<RoleType>; tenantType: WritableSignal<string> };
  let sessionExpiry: { manualSignIn: WritableSignal<boolean>; signIn: jest.Mock };

  async function createComponent(
    data: CredentialDetailsDrawerData = { procedureId: 'the-id' }
  ): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [
        CredentialDetailsDrawerComponent,
        HttpClientTestingModule,
        RouterTestingModule,
        TranslateModule.forRoot(),
      ],
      providers: [
        provideNoopAnimations(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: CredentialActionsService, useValue: { actionCompleted$ } },
        { provide: LoaderService, useValue: { isLoading$: of(false) } },
        { provide: AuthService, useValue: authService },
        { provide: SessionExpiryService, useValue: sessionExpiry },
      ],
    })
      .overrideComponent(CredentialDetailsDrawerComponent, {
        set: { providers: [{ provide: CredentialDetailsService, useValue: detailsService }] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(CredentialDetailsDrawerComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    dialogRef = { close: jest.fn() };
    actionCompleted$ = new Subject<void>();

    lifecycle$ = signal<IssuanceLifeCycleStatus | undefined>('VALID');
    credential$ = signal<Record<string, unknown> | undefined>({
      issuer: { id: 'did:elsi:issuer', organization: 'Engineering S.p.A.' },
    });
    mainModel$ = signal<EvaluatedExtendedDetailsField[] | undefined>([
      { key: 'mandator', type: 'group', value: [{ key: 'organization', type: 'key-value', value: 'Engineering S.p.A.' }] },
    ] as EvaluatedExtendedDetailsField[]);
    sideModel$ = signal<EvaluatedExtendedDetailsField[] | undefined>([]);
    showSide$ = signal(false);
    showRevoke$ = signal(false);
    showWithdraw$ = signal(false);
    showArchive$ = signal(false);
    issuance$ = signal<LoadedIssuanceDetail | undefined>({
      id: 'the-id',
      organization_identifier: 'VATES-B00000000',
      credential_configuration_id: 'learcredential.employee.w3c.1',
      life_cycle_status: 'VALID',
      subject: 'Andrea Romano',
      email: 'andrea.romano@engineering.it',
      delivery: 'email',
      valid_from: null,
      valid_until: null,
      created: '2026-06-20T10:00:00Z',
      created_by: 'ana@engineering.it',
      updated: '2026-06-25T16:42:00Z',
      credential: { vc: {} as never },
    });
    notice$ = signal<DetailNotice | null>(null);
    loadError$ = signal<unknown>(undefined);
    authService = { roleType: signal(RoleType.LEAR), tenantType: signal('simple') };
    sessionExpiry = { manualSignIn: signal(false), signIn: jest.fn() };

    detailsService = {
      credential$,
      credentialValidFrom$: signal('2025-01-01'),
      credentialValidUntil$: signal('2025-12-31'),
      credentialDisplayName$: signal('Learcredential.employee.w3c.1'),
      credentialTypeFamilyLabelKey$: signal<string | undefined>('credentialManagement.typeFamily.employee'),
      lifeCycleStatus$: lifecycle$,
      lifeCycleStatusClass$: signal<StatusClass | undefined>('status-valid'),
      email$: signal('andrea.romano@engineering.it'),
      issuerOrganization$: signal<string | undefined>('Engineering S.p.A.'),
      credentialFormat$: signal<CredentialFormatDisplay | undefined>({ labelKey: 'credentialIssuance.format.w3cVcDm', token: 'jwt_vc_json' }),
      mainViewModel$: mainModel$,
      sideViewModel$: sideModel$,
      showSideTemplateCard$: showSide$,
      showRevokeCredentialButton$: showRevoke$,
      showWithdrawCredentialButton$: showWithdraw$,
      showArchiveCredentialButton$: showArchive$,
      setProcedureId: jest.fn(),
      loadCredentialModels: jest.fn(),
      loadError$,
      credentialProcedureDetails$: issuance$,
      actionNotice$: notice$,
      readOnlyView$: signal(false),
      openRevokeCredentialDialog: jest.fn(),
      openWithdrawCredentialDialog: jest.fn(),
      openArchiveCredentialDialog: jest.fn(),
    };
  });

  afterEach(() => TestBed.resetTestingModule());

  it('loads the credential handed over through the dialog data', async () => {
    await createComponent({ procedureId: 'proc-42' });

    expect(detailsService['setProcedureId']).toHaveBeenCalledWith('proc-42');
    expect(detailsService['loadCredentialModels']).toHaveBeenCalled();
  });

  function showCredentialInformation(): void {
    (component as { showCredentialInformation: boolean }).showCredentialInformation = true;
    fixture.detectChanges();
  }

  it('keeps the Credential information section hidden for now', async () => {
    await createComponent();

    expect(fixture.nativeElement.querySelector('#drawer-credential-information')).toBeNull();
  });

  it('shows the validity window under Credential information, not in the header', async () => {
    await createComponent();
    showCredentialInformation();

    const section: HTMLElement = fixture.nativeElement.querySelector('#drawer-credential-information');
    expect(section.textContent).toContain('01-01-2025');
    expect(section.textContent).toContain('31-12-2025');
    expect(fixture.nativeElement.querySelector('.drawer__header').textContent).not.toContain('01-01-2025');
  });

  // The holder's email is shown in «Proceso» (wireframes); the contact email of Credential information stays hidden.
  it('keeps the contact email of Credential information hidden for now', async () => {
    await createComponent();
    showCredentialInformation();

    expect(fixture.nativeElement.querySelector('#drawer-credential-information').textContent)
      .not.toContain('andrea.romano@engineering.it');
  });

  it('shows the credential format under Credential information', async () => {
    await createComponent();
    showCredentialInformation();

    const section: HTMLElement = fixture.nativeElement.querySelector('#drawer-credential-information');
    expect(section.textContent).toContain('credentialDetails.credentialInformation');
    expect(section.querySelector('#drawer-format')?.textContent?.trim())
      .toBe('credentialIssuance.format.w3cVcDm');
  });

  it('falls back to the raw format when it has no label, and to a dash when there is none', async () => {
    const format$ = detailsService['credentialFormat$'] as WritableSignal<CredentialFormatDisplay | undefined>;
    format$.set({ labelKey: null, token: 'ldp_vc' });
    await createComponent();
    showCredentialInformation();
    const box = () => fixture.nativeElement.querySelector('#drawer-format');
    expect(box()?.textContent?.trim()).toBe('ldp_vc');

    format$.set(undefined);
    fixture.detectChanges();
    expect(box()?.textContent?.trim()).toBe('-');
  });

  it('titles the credential with its type family rather than its configuration id', async () => {
    await createComponent();

    expect(fixture.nativeElement.querySelector('.drawer__title')?.textContent?.trim())
      .toBe('credentialManagement.typeFamily.employee');
  });

  it('titles the credential with its display name when it belongs to no family', async () => {
    (detailsService['credentialTypeFamilyLabelKey$'] as WritableSignal<string | undefined>).set(undefined);
    (detailsService['credentialDisplayName$'] as WritableSignal<string>).set('Doctor ID');
    await createComponent();

    expect(fixture.nativeElement.querySelector('.drawer__title')?.textContent?.trim()).toBe('Doctor ID');
  });

  it('gives the title the id the dialog is labelled by', async () => {
    await createComponent();

    expect(fixture.nativeElement.querySelector('#drawer-title')?.classList).toContain('drawer__title');
  });

  it('names the issuing organization right after the status pill', async () => {
    await createComponent();

    const issuedBy: HTMLElement = fixture.nativeElement.querySelector('.drawer__issued-by');
    expect(issuedBy).toBeTruthy();
    expect(issuedBy.textContent).toContain('credentialDetails.issuedBy');
    expect(issuedBy.previousElementSibling?.classList).toContain('drawer__status');
  });

  it('omits the issued-by line when the issuer carries no organization', async () => {
    (detailsService['issuerOrganization$'] as WritableSignal<string | undefined>).set(undefined);
    await createComponent();

    expect(fixture.nativeElement.querySelector('.drawer__issued-by')).toBeNull();
  });

  // FR-05: the same icon and text as the list, from the single table of states.
  it('shows the state with the icon and the text of the list', async () => {
    await createComponent();

    const status: HTMLElement = fixture.nativeElement.querySelector('#drawer-status');
    expect(status.querySelector('mat-icon')?.textContent?.trim()).toBe('verified');
    expect(status.textContent).toContain('credentialManagement.statusLabel.VALID');
  });

  it('renders values as labelled boxes rather than Material form fields', async () => {
    await createComponent();

    expect(fixture.nativeElement.querySelector('mat-form-field')).toBeNull();
    expect(fixture.nativeElement.querySelector('.drawer__field-label')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('section:not(#drawer-credential-information):not(#drawer-process) .drawer__field-box')
      ?.textContent?.trim()).toBe('Engineering S.p.A.');
  });

  it('translates a value the schema marks as an i18n key', async () => {
    mainModel$.set([
      { key: '_root', type: 'group', value: [
        { key: 'gx:labelLevel', type: 'key-value', translateValue: true, value: 'credentialDetails.labelLevelValue.P+' },
      ] },
    ] as EvaluatedExtendedDetailsField[]);
    await createComponent();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', { credentialDetails: { labelLevelValue: { 'P+': 'Professional +' } } });
    translate.use('en');
    fixture.detectChanges();

    const box = fixture.nativeElement.querySelector('section:not(#drawer-credential-information):not(#drawer-process) .drawer__field-box');
    expect(box?.textContent?.trim()).toBe('Professional +');
    expect(box?.getAttribute('title')).toBe('Professional +');
  });

  it('tints only the powers claim, never any other custom-rendered section', async () => {
    await createComponent();

    expect(component.isPowersSection({ key: 'power', custom: {} } as never)).toBe(true);
    expect(component.isPowersSection({ key: 'gx:compliantCredentials', custom: {} } as never)).toBe(false);
    expect(component.isPowersSection({ key: 'power' } as never)).toBe(false);
  });

  it('stamps the revocation date, the last change of the process, only while it is revoked', async () => {
    await createComponent();

    expect(component.revokedAt$()).toBeUndefined();

    lifecycle$.set('REVOKED');
    expect(component.revokedAt$()).toBe('2026-06-25T16:42:00Z');
  });

  it('writes the revocation date in the active language', async () => {
    issuance$.update(issuance => ({ ...issuance!, updated: new Date(2026, 5, 25, 16, 42).toISOString() }));
    await createComponent();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('ca', { credentialDetails: { dateAtTime: '{{date}} a les {{time}}' } });
    translate.use('ca');

    lifecycle$.set('REVOKED');
    fixture.detectChanges();

    const revokedOn = (fixture.nativeElement as HTMLElement).querySelector('.drawer__revoked-on')!;
    expect(revokedOn.textContent).toContain('25 juny 2026 a les 16:42');
  });

  it('shows the revocation date once the detail has loaded', async () => {
    issuance$.set(undefined);
    await createComponent();
    lifecycle$.set('REVOKED');

    expect(component.revokedAt$()).toBeUndefined();

    issuance$.set({ updated: '2026-06-25T16:42:00Z' } as LoadedIssuanceDetail);
    expect(component.revokedAt$()).toBe('2026-06-25T16:42:00Z');
  });

  // AD-4, ES-07: the panel stays open with the message of the answer.
  it('stays open with the message of the detail when the read fails', async () => {
    await createComponent();

    loadError$.set({ key: 'credentialManagement.messages.detail.internalError', sessionExpired: false, refreshDetail: false, noResults: false });
    fixture.detectChanges();

    expect(dialogRef.close).not.toHaveBeenCalled();
    const error: HTMLElement = fixture.nativeElement.querySelector('#drawer-detail-error');
    expect(error.textContent).toContain('credentialManagement.messages.detail.internalError');
    expect(error.getAttribute('role')).toBe('alert');
  });

  // AC-16 with the loop guard: an expiry right after a sign-in is offered as a button, not redirected again.
  it('offers "Iniciar sesión" only when the expiry repeats right after a sign-in', async () => {
    await createComponent();
    expect(fixture.nativeElement.querySelector('#drawer-sign-in')).toBeNull();

    sessionExpiry.manualSignIn.set(true);
    fixture.detectChanges();
    const signIn: HTMLButtonElement = fixture.nativeElement.querySelector('#drawer-sign-in');
    expect(signIn.textContent).toContain('credentialManagement.messages.signIn');

    signIn.click();

    expect(sessionExpiry.signIn).toHaveBeenCalledTimes(1);
  });

  it('stays open with a message when the procedure carries no credential', async () => {
    await createComponent();

    loadError$.set('missingCredential');
    fixture.detectChanges();

    expect(dialogRef.close).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('#drawer-load-error')).toBeTruthy();
  });

  it('closes without a result, because refreshing the list is not its job', async () => {
    await createComponent();

    component.close();

    expect(dialogRef.close).toHaveBeenCalledWith();
  });

  it('does not close itself when an action completes', async () => {
    await createComponent();

    actionCompleted$.next();

    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('does not render the issuer and credential-status sections', async () => {
    showSide$.set(true);
    sideModel$.set([
      { key: 'issuer', type: 'group', value: [{ key: 'commonName', type: 'key-value', value: 'Issuer Seal' }] },
      { key: 'credentialStatus', type: 'group', value: [{ key: 'statusListIndex', type: 'key-value', value: '4242' }] },
    ] as EvaluatedExtendedDetailsField[]);
    await createComponent();

    const text = fixture.nativeElement.textContent;
    expect(text).not.toContain('Issuer Seal');
    expect(text).not.toContain('4242');
  });

  it('offers only Close when the status has no action', async () => {
    await createComponent();

    const footer: HTMLElement = fixture.nativeElement.querySelector('.drawer__footer');
    expect(footer.querySelectorAll('button')).toHaveLength(1);
    expect(footer.querySelector('#drawer-close-primary')).toBeTruthy();
  });

  it.each([
    ['#drawer-withdraw', () => showWithdraw$.set(true)],
    ['#drawer-revoke', () => showRevoke$.set(true)],
    ['#drawer-archive', () => showArchive$.set(true)],
  ])('places %s right before Close', async (selector, enable) => {
    enable();
    await createComponent();

    const close: HTMLElement = fixture.nativeElement.querySelector('#drawer-close-primary');
    const previous = close.previousElementSibling as HTMLElement;
    expect(previous.matches(selector) || previous.querySelector(selector)).toBeTruthy();
  });

  it('renders a single action even if more than one would apply', async () => {
    showWithdraw$.set(true);
    showArchive$.set(true);
    await createComponent();

    const footer: HTMLElement = fixture.nativeElement.querySelector('.drawer__footer');
    expect(footer.querySelectorAll('button')).toHaveLength(2);
    expect(footer.querySelector('#drawer-archive')).toBeNull();
  });

  it.each([
    ['#drawer-revoke', 'openRevokeCredentialDialog', () => showRevoke$.set(true)],
    ['#drawer-withdraw', 'openWithdrawCredentialDialog', () => showWithdraw$.set(true)],
    ['#drawer-archive', 'openArchiveCredentialDialog', () => showArchive$.set(true)],
  ])('wires %s to %s', async (selector, method, enable) => {
    enable();
    await createComponent();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector(selector);
    expect(button).toBeTruthy();
    button.click();

    expect(detailsService[method]).toHaveBeenCalled();
  });

  it('offers Revoke enabled, with nothing wrapped around it: the Issuer decides what can be revoked', async () => {
    showRevoke$.set(true);
    await createComponent();

    const button: HTMLButtonElement = fixture.nativeElement.querySelector('#drawer-revoke');
    expect(button.disabled).toBe(false);
    expect(button.parentElement?.classList.contains('drawer__footer')).toBe(true);
  });

  it('does not offer a credential-status check — that action is wallet-only', async () => {
    await createComponent();

    expect(fixture.nativeElement.querySelector('#drawer-check-status')).toBeNull();
  });
  describe('process data (FR-06, wireframes «Proceso»)', () => {
    const process = (): HTMLElement => fixture.nativeElement.querySelector('#drawer-process');

    it('shows the data of the process the query API gives', async () => {
      await createComponent();

      const text = process().textContent!;
      expect(text).toContain('credentialDetails.process.title');
      expect(text).toContain('Andrea Romano');
      expect(text).toContain('andrea.romano@engineering.it');
      expect(text).toContain('credentialManagement.delivery.email');
      expect(process().querySelector('#drawer-process-validity')!.textContent!.trim()).toBe('—');
      expect(process().querySelector('#drawer-process-created')!.textContent).toContain('credentialDetails.process.createdBy');
    });

    it('shows the organization only when the scope spans several organizations (FR-02)', async () => {
      await createComponent();
      expect(process().querySelector('#drawer-process-organization')).toBeNull();

      authService.roleType.set(RoleType.TENANT_ADMIN);
      authService.tenantType.set('multi_org');
      fixture.detectChanges();

      expect(process().querySelector('#drawer-process-organization')!.textContent).toContain('VATES-B00000000');
    });

    it('is not shown until the detail has loaded', async () => {
      issuance$.set(undefined);
      await createComponent();

      expect(process()).toBeNull();
    });
  });

  describe('outcome of an action (FR-10)', () => {
    it('shows the success message above the header', async () => {
      await createComponent();

      notice$.set({ key: 'credentialManagement.messages.actions.withdrawn', kind: 'success' });
      fixture.detectChanges();

      const notice: HTMLElement = fixture.nativeElement.querySelector('#drawer-notice');
      expect(notice.textContent).toContain('credentialManagement.messages.actions.withdrawn');
      expect(notice.getAttribute('role')).toBe('status');
      expect(notice.nextElementSibling?.classList).toContain('drawer__header');
    });

    it('shows a rejection as an alert', async () => {
      await createComponent();

      notice$.set({ key: 'credentialManagement.messages.actions.forbidden', kind: 'error' });
      fixture.detectChanges();

      const notice: HTMLElement = fixture.nativeElement.querySelector('#drawer-notice');
      expect(notice.getAttribute('role')).toBe('alert');
      expect(notice.classList).toContain('drawer__notice--error');
    });

    it('shows nothing before any action', async () => {
      await createComponent();

      expect(fixture.nativeElement.querySelector('#drawer-notice')).toBeNull();
    });
  });

  // AD-6: the archived view opens the detail without any action.
  it.each([
    [{ procedureId: 'the-id', readOnly: true }, true],
    [{ procedureId: 'the-id' }, false],
  ] as const)('tells the details service whether it is the archived view (%o)', async (data, readOnly) => {
    await createComponent(data);

    expect((detailsService['readOnlyView$'] as WritableSignal<boolean>)()).toBe(readOnly);
  });
});
