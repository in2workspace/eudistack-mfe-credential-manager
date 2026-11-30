import { computed, DestroyRef, inject, Injectable, Injector, Signal, signal, WritableSignal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { filter, forkJoin, map, Observable, take, timer } from 'rxjs';
import { IssuanceQueryService } from 'src/app/core/services/issuance-query.service';
import { IssuanceDetail, IssuanceLifeCycleStatus } from 'src/app/core/models/dto/issuance-query.dto';
import { CredentialIssuerMetadataService } from 'src/app/core/services/credential-issuer-metadata.service';
import { CredentialConfigurationDto } from 'src/app/core/models/dto/credential-issuer-metadata.dto';
import { DialogWrapperService } from 'src/app/shared/components/dialog/dialog-wrapper/dialog-wrapper.service';
import { CredentialStatus, LEARCredential } from 'src/app/core/models/entity/lear-credential';
import { ComponentPortal } from '@angular/cdk/portal';
import { EvaluatedExtendedDetailsField, ViewModelSchema, EvaluatedViewModelSchema, DetailsField, EvaluatedDetailsField, CustomDetailsField, EvaluatedExtendedDetailsGroupField } from 'src/app/core/models/entity/lear-credential-details';
import { LifeCycleStatusService } from 'src/app/shared/services/life-cycle-status.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { RoleType } from 'src/app/core/models/enums/auth-rol-type.enum';
import { CredentialActionsService, IssuanceActionOutcome } from './credential-actions.service';
import { IssuanceMessage, toIssuanceMessage } from 'src/app/features/credential-management/helpers/issuance-query-error.helpers';
import { LEARCredentialDataNormalizer } from '../utils/lear-credential-data-normalizer';
import { DynamicSchemaBuilder } from './dynamic-schema-builder.service';
import { StatusClass } from 'src/app/core/models/entity/lear-credential-management';
import { statusHasRevokeCredentialButton, statusHasWithdrawCredentialButton, statusHasArchiveCredentialButton } from '../helpers/actions-helpers';
import { DialogComponent } from 'src/app/shared/components/dialog/dialog-component/dialog.component';
import { matchLegacyConfig, normalizeLegacyCredential } from '../legacy/legacy-credential-support';
import { readSpecificCredentialType } from '../fallback/lear-credential-fallback-schema';
import { getCredentialTypeFamilyLabelKey } from 'src/app/core/helpers/credential-type-family';
import { CredentialFormat, FORMAT_LABEL_MAP } from 'src/app/core/models/entity/lear-credential-issuance';
import { parseCredentialConfigurationId } from 'src/app/core/helpers/credential-configuration-id';
import { FORMAT_FAMILY_LABEL_KEYS } from 'src/app/features/settings/catalog/catalog.models';

/** Time the "session expired" message stays on screen before the sign-in starts (same as the list). */
export const DETAIL_SESSION_EXPIRED_REDIRECT_MS = 3000;

/**
 * The detail of the query API (contract of design EUD-255 1.1) ready for the panel: the process data as the
 * API gives it, and the attestation data normalized once for the schema builders, plus the raw one for the
 * format-aware paths of the dynamic schema.
 */
export interface LoadedIssuanceDetail extends Omit<IssuanceDetail, 'credential'> {
  credential: { vc: LEARCredential };
  rawVc?: unknown;
}

/** The message the panel shows above its header: the outcome of an action, or why the detail did not load. */
export interface DetailNotice {
  key: string;
  kind: 'success' | 'error';
}

/** A credential format ready to render: its i18n key, or the raw token when the UI has no label for it. */
export interface CredentialFormatDisplay {
  readonly labelKey: string | null;
  readonly token: string;
}


@Injectable() //provided in component
export class CredentialDetailsService {
  // CREDENTIAL DATA
  public procedureId$ = signal<string>('');
  public credentialProcedureDetails$ = signal<LoadedIssuanceDetail | undefined>(undefined);
  /** `missingCredential`: the process came without attestation data; a message: the detail could not be read. */
  public loadError$ = signal<'missingCredential' | IssuanceMessage | undefined>(undefined);
  /** The message of the last action, shown above the header (design EUD-303 AD-5). */
  public actionNotice$ = signal<DetailNotice | null>(null);
  /** True once a withdraw or archive may have changed the process while the panel is open. */
  public changedByAction$ = signal(false);
  /** The archived view opens the detail without any action (design EUD-303 AD-6). */
  public readonly readOnlyView$ = signal(false);
  public lifeCycleStatus$ = computed<IssuanceLifeCycleStatus | undefined>(() => {
    return this.credentialProcedureDetails$()?.life_cycle_status;
  });
  public email$ = computed<string | undefined>(() => {
    return this.credentialProcedureDetails$()?.email;
  });
  public credential$ = computed<LEARCredential | undefined>(() => {
    const credentialProcedureData = this.credentialProcedureDetails$();
    return credentialProcedureData?.credential?.vc;
  });
  public credentialValidFrom$ = computed<string>(() => {
    return this.credential$()?.validFrom ?? '';
  });
  public credentialValidUntil$ = computed<string>(() => {
    return this.credential$()?.validUntil ?? '';
  });
  public credentialType$ = computed<string | undefined>(() => {
    return this.credentialProcedureDetails$()?.credential_configuration_id;
  });
  public issuerOrganization$ = computed<string | undefined>(() => {
    const issuer = this.credential$()?.issuer;
    return issuer && typeof issuer === 'object' ? issuer.organization || undefined : undefined;
  });
  private readonly credentialConfig$ = computed<CredentialConfigurationDto | undefined>(() => {
    const configId = this.credentialType$();
    const config = configId ? this.metadataService.getConfigurationById(configId) : undefined;
    // --- LEGACY fallback (see legacy/legacy-credential-support.ts) ---
    return config ?? matchLegacyConfig(this.credential$()?.type, this.metadataService.getAllConfigurations())?.config;
    // --- end LEGACY fallback ---
  });
  public credentialDisplayName$ = computed<string>(() => {
    // --- FALLBACK (see fallback/lear-credential-fallback-schema.ts) ---
    // The type shown in the header must never be blank, even for a credential carrying no
    // configuration id: its own specific type name is the last thing left to name it by.
    const unnamed = this.credentialType$() ?? readSpecificCredentialType(this.credential$()) ?? '';
    // --- end FALLBACK ---
    const displays = this.credentialConfig$()?.credential_metadata?.display;
    if (displays?.length) {
      const lang = navigator?.language?.split('-')[0] ?? 'en';
      return displays.find(d => d.locale === lang)?.name
        ?? displays.find(d => d.locale === 'en')?.name
        ?? displays[0].name
        ?? unnamed;
    }
    return unnamed;
  });
  public credentialTypeFamilyLabelKey$ = computed<string | undefined>(() =>
    getCredentialTypeFamilyLabelKey(this.credentialType$() ?? readSpecificCredentialType(this.credential$()) ?? '')
  );
  public credentialFormat$ = computed<CredentialFormatDisplay | undefined>(() => {
    const format = this.credentialConfig$()?.format;
    if (format) {
      return { labelKey: FORMAT_LABEL_MAP[format as CredentialFormat] ?? null, token: format };
    }
    // Metadata does not describe this credential: the id's format segment is the only signal left.
    const configId = this.credentialType$();
    const formatFamily = configId ? parseCredentialConfigurationId(configId)?.formatFamily : undefined;
    return formatFamily
      ? { labelKey: FORMAT_FAMILY_LABEL_KEYS[formatFamily] ?? null, token: formatFamily }
      : undefined;
  });
  public lifeCycleStatusClass$: Signal<StatusClass | undefined>;
  public credentialStatus$ = computed<CredentialStatus | undefined>(() => {
    return this.credential$()?.credentialStatus;
  })

  //MODELS
  public sideViewModel$: WritableSignal<EvaluatedExtendedDetailsField[] | undefined> = signal(undefined);
  // Currently this contains the Credential Subject data
  public mainViewModel$: WritableSignal<EvaluatedExtendedDetailsField[] | undefined> = signal(undefined);
  public showSideTemplateCard$ = computed<boolean>(() =>
    Boolean(this.sideViewModel$()?.length)
  );

  //BUTTONS — hidden only in the platform read-only view. Which credentials an administrator may act on
  // is the Issuer's decision (EUD-253 R1/E7/R2): a tenant administrator acts on every organization of
  // its tenant, an organization administrator only lists its own, and the attestation content never
  // takes part (FR-07).
  private readonly authService = inject(AuthService);
  private readonly canWrite = computed<boolean>(() =>
    this.authService.roleType() !== RoleType.SYSADMIN_READONLY && !this.readOnlyView$()
  );

  public showRevokeCredentialButton$ = computed<boolean>(() => {
    const status = this.lifeCycleStatus$();
    return this.canWrite() && !!status && statusHasRevokeCredentialButton(status);
  });

  public showWithdrawCredentialButton$ = computed<boolean>(() => {
    const status = this.lifeCycleStatus$();
    return this.canWrite() && !!status && statusHasWithdrawCredentialButton(status);
  });

  public showActionsButtonsContainer$ = computed<boolean>(() => {
    return this.showRevokeCredentialButton$() || this.showWithdrawCredentialButton$() || this.showArchiveCredentialButton$()
  });

  public showArchiveCredentialButton$ = computed<boolean>(() => {
    const status = this.lifeCycleStatus$();
    return this.canWrite() && !!status && statusHasArchiveCredentialButton(status);
  });

  private readonly actionsService = inject(CredentialActionsService);
  private readonly issuanceQuery = inject(IssuanceQueryService);
  private readonly normalizer = new LEARCredentialDataNormalizer();
  private readonly metadataService = inject(CredentialIssuerMetadataService);
  private readonly dynamicSchemaBuilder = inject(DynamicSchemaBuilder);
  private readonly dialog = inject(DialogWrapperService);
  private readonly statusService = inject(LifeCycleStatusService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  public constructor(){
    this.lifeCycleStatusClass$ = computed<StatusClass | undefined>(() => {
      const status = this.lifeCycleStatus$();
      if(!status) return 'status-default';
      return this.statusService.mapStatusToClass(status)
    });

    // A revocation leaves the drawer open: read the detail again so it shows the attestation as Revoked.
    this.actionsService.credentialRevoked$
      .pipe(
        filter(issuanceId => issuanceId === this.credentialProcedureDetails$()?.id),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(() => this.loadCredentialModels());
  }

  public setProcedureId(id: string) {
    this.procedureId$.set(id);
  }

  public loadCredentialModels(): void {
    forkJoin([
      this.loadCredentialDetails(),
      this.metadataService.loadMetadata(),
    ]).subscribe({
      next: ([data]) => {
        this.loadError$.set(undefined);
        this.credentialProcedureDetails$.set(data);
        const vc = this.credential$();
        if (!vc) {
          this.loadError$.set('missingCredential');
          return;
        }

        // Dynamic schemas use rawVc (format-aware paths); hardcoded schemas use normalized vc
        const { schema, vcForEvaluation } = this.resolveSchema(data, vc);
        const mappedSchema = this.evaluateSchemaValues(schema, vcForEvaluation);
        this.setViewModels(mappedSchema, this.injector);
      },
      // The panel stays open with the message of the answer (design EUD-303 AD-4); the API's text is never shown.
      error: error => {
        const message = toIssuanceMessage('detail', error);
        this.loadError$.set(message);
        if (message.sessionExpired) {
          this.signInAgain();
        }
      },
    });
  }

  private resolveSchema(data: LoadedIssuanceDetail, vc: LEARCredential): { schema: ViewModelSchema; vcForEvaluation: LEARCredential } {
    const configId = data.credential_configuration_id;
    if (configId) {
      const config = this.metadataService.getConfigurationById(configId);
      if (config?.credential_metadata?.claims?.length) {
        const rawVc = (data.rawVc ?? vc) as LEARCredential;
        return {
          schema: this.dynamicSchemaBuilder.buildSchema(configId, config, rawVc),
          vcForEvaluation: rawVc,
        };
      }
    }

    // --- LEGACY fallback (see legacy/legacy-credential-support.ts) ---
    // Pre-versioned credentials store a legacy configuration id that no longer
    // matches the issuer metadata; resolve them by their VC type instead.
    const legacyMatch = matchLegacyConfig(vc.type, this.metadataService.getAllConfigurations());
    if (legacyMatch?.config?.credential_metadata?.claims?.length) {
      const normalizedVc = normalizeLegacyCredential((data.rawVc ?? vc) as LEARCredential);
      return {
        schema: this.dynamicSchemaBuilder.buildSchema(legacyMatch.configId, legacyMatch.config, normalizedVc),
        vcForEvaluation: normalizedVc,
      };
    }
    // --- end LEGACY fallback ---

    // --- FALLBACK (see fallback/lear-credential-fallback-schema.ts) ---
    // Nothing in the metadata describes this credential. If it is a LEAR credential, its
    // mandate shape is known independently of the metadata, so show the minimum fields
    // rather than an empty screen. Evaluated against the NORMALIZED credential (uniform
    // credentialSubject.mandate paths for W3C and SD-JWT alike), with the legacy pass on
    // top for tmf_* powers — it is idempotent on modern data.
    const fallbackVc = normalizeLegacyCredential(vc);
    const fallbackSchema = this.dynamicSchemaBuilder.buildFallbackSchema(configId, fallbackVc);
    if (fallbackSchema) {
      console.warn(
        `No credential_metadata.claims for credential "${configId ?? 'unknown'}"; ` +
        `falling back to the hardcoded LEAR credential schema (minimum fields only).`
      );
      return { schema: fallbackSchema, vcForEvaluation: fallbackVc };
    }
    // --- end FALLBACK ---

    throw new Error(
      `No schema available for credential "${configId ?? 'unknown'}". ` +
      `Ensure credential_metadata.claims is configured in the issuer.`
    );
  }

  public openWithdrawCredentialDialog(): void {
    if(!this.showWithdrawCredentialButton$()){
      console.error("Only credentials with status DRAFT can be withdrawn.");
      this.dialog.openErrorInfoDialog(DialogComponent, 'error.unknown_error');
      return;
    }

    const procedureId = this.getProcedureId();
    if(!procedureId){
      console.error("Couldn't get procedure id from vc.");
      this.dialog.openErrorInfoDialog(DialogComponent, 'error.unknown_error');
      return;
    }
    this.actionsService.openWithdrawCredentialDialog(procedureId).subscribe(outcome => this.onActionOutcome(outcome));
  }

  public openRevokeCredentialDialog(): void{
    if(this.lifeCycleStatus$() !== 'VALID'){
      console.error("Only credentials with status VALID can be revoked.");
      this.dialog.openErrorInfoDialog(DialogComponent, 'error.unknown_error');
      return;
    }

    const issuanceId = this.credentialProcedureDetails$()?.id;
    if(!issuanceId){
      console.error("Couldn't get issuance id from credential.");
      this.dialog.openErrorInfoDialog(DialogComponent, 'error.unknown_error');
      return;
    }
    return this.actionsService.openRevokeCredentialDialog(issuanceId);
  }

  public openArchiveCredentialDialog(): void {
    if(!this.showArchiveCredentialButton$()){
      console.error("Only credentials with status WITHDRAWN, REVOKED or EXPIRED can be archived.");
      this.dialog.openErrorInfoDialog(DialogComponent, 'error.unknown_error');
      return;
    }
    const procedureId = this.getProcedureId();
    if(!procedureId){
      console.error("Couldn't get procedure id from credential.");
      this.dialog.openErrorInfoDialog(DialogComponent, 'error.unknown_error');
      return;
    }
    this.actionsService.openArchiveCredentialDialog(procedureId).subscribe(outcome => this.onActionOutcome(outcome));
  }

  /**
   * The panel keeps open after an action (design EUD-303 AD-5): it shows the message of the answer and, when the
   * action was accepted or the process had already changed, reads the detail again to show the new state.
   * Any other rejection leaves the state as it was (FR-10).
   */
  private onActionOutcome(outcome: IssuanceActionOutcome): void {
    this.actionNotice$.set({ key: outcome.message.key, kind: outcome.accepted ? 'success' : 'error' });
    if (outcome.message.refreshDetail) {
      this.changedByAction$.set(true);
      this.loadCredentialModels();
    }
    if (outcome.message.sessionExpired) {
      this.signInAgain();
    }
  }

  private signInAgain(): void {
    timer(DETAIL_SESSION_EXPIRED_REDIRECT_MS)
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.authService.login());
  }

  private getProcedureId(): string{
    return this.procedureId$();
  }

  /**
   * The detail of the query API with its attestation data normalized. The API returns the data stored at
   * issuance; a legacy JWT payload still wraps it in `vc`.
   */
  private loadCredentialDetails(): Observable<LoadedIssuanceDetail> {
    return this.issuanceQuery.detail(this.procedureId$()).pipe(
      map(detail => {
        const stored = (detail.credential ?? {}) as Record<string, unknown>;
        const credentialData = ('vc' in stored ? stored['vc'] : stored) as LEARCredential;
        return {
          ...detail,
          credential: { vc: this.normalizer.normalizeLearCredential(credentialData) },
          rawVc: credentialData,
        };
      })
    );
  }

private evaluateSchemaValues(
  schema: ViewModelSchema,
  credential: LEARCredential
): EvaluatedViewModelSchema {
  const evaluateFields = (fields: DetailsField[]): EvaluatedDetailsField[] =>
    fields.map(field => this.evaluateField(field, credential));

  const mainEvaluated = evaluateFields(schema.main);

  const sideEvaluated = evaluateFields(schema.side)
    .filter(field => this.shouldIncludeSideField(field));

  return {
    main: mainEvaluated,
    side: sideEvaluated
  };
}

private evaluateField(
  field: DetailsField,
  credential: LEARCredential
): EvaluatedDetailsField {
  const evaluateCustom = (custom: CustomDetailsField) => ({
    ...custom,
    value: this.safeCompute(custom.value, credential, custom.token.toString())
  });


  if (field.type === 'key-value') {
    const keyValueField = field;
    const evaluatedKeyValueField: EvaluatedDetailsField = {
      ...keyValueField,
      value: this.safeCompute(keyValueField.value, credential, keyValueField.key),
      custom: keyValueField.custom ? evaluateCustom(keyValueField.custom) : undefined
    };
    return evaluatedKeyValueField;
  }


  const rawGroup = field.value;
  let children: DetailsField[];
  try {
    children = typeof rawGroup === 'function'
      ? rawGroup(credential)
      : rawGroup;
  } catch (e) {
    console.error(`Error evaluating group "${field.key}":`, e);
    children = [];
  }

  return {
    ...field,
    value: children.map(child => this.evaluateField(child, credential)),
    custom: field.custom ? evaluateCustom(field.custom) : undefined
  };
}

  private safeCompute<T>(
    raw: T | ((c: LEARCredential) => T),
    credential: LEARCredential,
    fieldKey?: string
  ): T | null {
    try {
      const val = typeof raw === 'function'
        ? (raw as (c: LEARCredential) => T)(credential)
        : raw;
      return val || null;
    } catch (e) {
      const keyPart = fieldKey ? ' "' + fieldKey + '"' : '';
      console.error(`Error when mapping${keyPart}:`, e);
      return null;
    }
  }

  private shouldIncludeSideField(field: EvaluatedDetailsField): boolean {
  if (field.key !== 'issuer') {
    return true;
  }

  if (field.type === 'key-value') {
    return field.value !== null;
  }

  const children = Array.isArray(field.value)
    ? field.value
    : [];

  const allChildrenNull = children.every(child => {
    if (child.type === 'key-value') {
      return child.value === null;
    }
    return true;
  });

  return !allChildrenNull;
}

  // add "portal" prop to fields
  private extendFields(fields: EvaluatedDetailsField[], injector: Injector): EvaluatedExtendedDetailsField[] {
      return fields.map((field) => {
        let extended: EvaluatedExtendedDetailsField = { ...field };

        if (field.custom) {
          const childInjector = Injector.create({
            parent: injector,
            providers: [
              { provide: field.custom.token, useValue: field.custom.value }
            ]
          });

          extended.portal = new ComponentPortal(
            field.custom.component,
            null,
            childInjector
          );
        }

        if (field.type === 'group') {
          const groupField = field;
          extended = { ...extended } as EvaluatedExtendedDetailsGroupField;
          extended.value = this.extendFields(groupField.value, injector);
        }

        return extended;
      });
    }

  private setViewModels(schema: EvaluatedViewModelSchema, injector: Injector){
    const extendedMainSchema = this.extendFields(schema.main, injector);
    const extendedSideSchema = this.extendFields(schema.side, injector);

    this.mainViewModel$.set(extendedMainSchema);
    this.sideViewModel$.set(extendedSideSchema);
  }

}
