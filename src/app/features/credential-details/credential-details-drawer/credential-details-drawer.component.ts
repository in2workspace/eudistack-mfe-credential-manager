import { AsyncPipe, DatePipe } from '@angular/common';
import { Component, computed, inject, OnInit, Signal, WritableSignal } from '@angular/core';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatButton } from '@angular/material/button';
import { MatIcon } from '@angular/material/icon';
import { PortalModule } from '@angular/cdk/portal';
import { TranslatePipe } from '@ngx-translate/core';
import { Observable } from 'rxjs';
import { AddPrefixPipe } from 'src/app/shared/pipes/add-prefix.pipe';
import { CapitalizePipe } from 'src/app/shared/pipes/capitalize.pipe';
import { LocalizedDatePipe } from 'src/app/shared/pipes/localized-date.pipe';
import { LoaderService } from 'src/app/shared/services/loader.service';
import { LifeCycleStatusService } from 'src/app/shared/services/life-cycle-status.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { SessionExpiryService } from 'src/app/core/services/session-expiry.service';
import { RoleType } from 'src/app/core/models/enums/auth-rol-type.enum';
import { IssuanceLifeCycleStatus } from 'src/app/core/models/dto/issuance-query.dto';
import { EvaluatedExtendedDetailsField } from 'src/app/core/models/entity/lear-credential-details';
import { StatusClass } from 'src/app/core/models/entity/lear-credential-management';
import { CredentialDetailsService, CredentialFormatDisplay, DetailNotice, LoadedIssuanceDetail } from '../services/credential-details.service';

export interface CredentialDetailsDrawerData {
  procedureId: string;
  /** Opened from the archived view: no action at all (design EUD-303 AD-6). */
  readOnly?: boolean;
}


@Component({
  selector: 'app-credential-details-drawer',
  standalone: true,
  imports: [
    AddPrefixPipe,
    CapitalizePipe,
    AsyncPipe,
    DatePipe,
    LocalizedDatePipe,
    MatButton,
    MatIcon,
    PortalModule,
    TranslatePipe,
  ],
  providers: [CredentialDetailsService],
  templateUrl: './credential-details-drawer.component.html',
  styleUrl: './credential-details-drawer.component.scss',
})
export class CredentialDetailsDrawerComponent implements OnInit {
  public readonly credentialValidFrom$: Signal<string>;
  public readonly credentialValidUntil$: Signal<string>;
  public readonly credentialDisplayName$: Signal<string>;
  public readonly credentialTypeFamilyLabelKey$: Signal<string | undefined>;
  public readonly lifeCycleStatus$: Signal<IssuanceLifeCycleStatus | undefined>;
  public readonly lifeCycleStatusClass$: Signal<StatusClass | undefined>;
  public readonly email$: Signal<string | undefined>;
  public readonly issuerOrganization$: Signal<string | undefined>;
  public readonly credentialFormat$: Signal<CredentialFormatDisplay | undefined>;
  // Hidden until the design team answers how the credential information section should look.
  public readonly showCredentialInformation = false;
  // Hidden for now: the contact email stays out of the drawer until it is asked for.
  public readonly showContactEmail = false;

  public readonly mainViewModel$: WritableSignal<EvaluatedExtendedDetailsField[] | undefined>;

  public readonly showRevokeCredentialButton$: Signal<boolean>;
  public readonly showWithdrawCredentialButton$: Signal<boolean>;
  public readonly showArchiveCredentialButton$: Signal<boolean>;

  public readonly isLoading$: Observable<boolean>;

  /** The process data of the wireframes («Proceso»), as the query API gives it. */
  public readonly issuance$: Signal<LoadedIssuanceDetail | undefined>;
  public readonly revokedAt$: Signal<string | undefined>;
  public readonly missingCredential$: Signal<boolean>;
  /** Why the detail could not be read (AD-4); the panel stays open with it. */
  public readonly loadErrorKey$: Signal<string | undefined>;
  public readonly actionNotice$: Signal<DetailNotice | null>;
  /** The scope spans several organizations (FR-02): TENANT_ADMIN of a multi_org tenant, as in the list. */
  public readonly showsOrganization$: Signal<boolean>;
  public readonly statusIcon$: Signal<string | undefined>;
  public readonly statusLabelKey$: Signal<string | undefined>;

  private readonly data = inject<CredentialDetailsDrawerData>(MAT_DIALOG_DATA);
  private readonly dialogRef = inject<MatDialogRef<CredentialDetailsDrawerComponent>>(MatDialogRef);
  private readonly detailsService = inject(CredentialDetailsService);
  private readonly loader = inject(LoaderService);
  private readonly statusService = inject(LifeCycleStatusService);
  private readonly authService = inject(AuthService);
  private readonly sessionExpiry = inject(SessionExpiryService);
  /** The expiry repeated right after an automatic sign-in: the panel offers the sign-in as a button. */
  public readonly manualSignIn$ = this.sessionExpiry.manualSignIn;

  public constructor() {
    this.isLoading$ = this.loader.isLoading$;
    this.credentialValidFrom$ = this.detailsService.credentialValidFrom$;
    this.credentialValidUntil$ = this.detailsService.credentialValidUntil$;
    this.credentialDisplayName$ = this.detailsService.credentialDisplayName$;
    this.credentialTypeFamilyLabelKey$ = this.detailsService.credentialTypeFamilyLabelKey$;
    this.lifeCycleStatus$ = this.detailsService.lifeCycleStatus$;
    this.lifeCycleStatusClass$ = this.detailsService.lifeCycleStatusClass$;
    this.email$ = this.detailsService.email$;
    this.issuerOrganization$ = this.detailsService.issuerOrganization$;
    this.credentialFormat$ = this.detailsService.credentialFormat$;
    this.mainViewModel$ = this.detailsService.mainViewModel$;
    this.showRevokeCredentialButton$ = this.detailsService.showRevokeCredentialButton$;
    this.showWithdrawCredentialButton$ = this.detailsService.showWithdrawCredentialButton$;
    this.showArchiveCredentialButton$ = this.detailsService.showArchiveCredentialButton$;
    this.issuance$ = this.detailsService.credentialProcedureDetails$;
    this.actionNotice$ = this.detailsService.actionNotice$;

    // The backend exposes no revocation instant: the last change of a Revoked process is its revocation.
    this.revokedAt$ = computed<string | undefined>(() =>
      this.lifeCycleStatus$() === 'REVOKED' ? this.issuance$()?.updated : undefined
    );
    this.missingCredential$ = computed(() => this.detailsService.loadError$() === 'missingCredential');
    this.loadErrorKey$ = computed(() => {
      const error = this.detailsService.loadError$();
      return error && error !== 'missingCredential' ? error.key : undefined;
    });
    this.showsOrganization$ = computed(() =>
      this.authService.roleType() === RoleType.TENANT_ADMIN && this.authService.tenantType() === 'multi_org'
    );
    this.statusIcon$ = computed(() => {
      const status = this.lifeCycleStatus$();
      return status ? this.statusService.getStatusIcon(status) : undefined;
    });
    this.statusLabelKey$ = computed(() => {
      const status = this.lifeCycleStatus$();
      return status ? this.statusService.getStatusLabelKey(status) : undefined;
    });
  }

  public signIn(): void {
    this.sessionExpiry.signIn();
  }

  public isPowersSection(section: EvaluatedExtendedDetailsField): boolean {
    return Boolean(section.custom) && (section.key ?? '').toLowerCase().includes('power');
  }

  public ngOnInit(): void {
    this.detailsService.readOnlyView$.set(!!this.data.readOnly);
    this.detailsService.setProcedureId(this.data.procedureId);
    this.detailsService.loadCredentialModels();
  }

  public close(): void {
    this.dialogRef.close();
  }

  public openWithdrawCredentialDialog(): void {
    this.detailsService.openWithdrawCredentialDialog();
  }

  public openRevokeCredentialDialog(): void {
    this.detailsService.openRevokeCredentialDialog();
  }

  public openArchiveCredentialDialog(): void {
    this.detailsService.openArchiveCredentialDialog();
  }
}
