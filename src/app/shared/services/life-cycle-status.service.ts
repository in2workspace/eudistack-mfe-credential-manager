import { Injectable } from '@angular/core';
import { StatusClass, DefinedStatusClass, StatusClassFromDefined, STATUSES_WITH_DEFINED_CLASS, STATUS_ICON_MAP, DEFAULT_STATUS_ICON } from 'src/app/core/models/entity/lear-credential-management';

/**
 * The single table of life-cycle states of the attestation section: the same icon, tint and text in the
 * list and in the detail panel (PRD EUD-303 FR-05).
 */
@Injectable({
  providedIn: 'root'
})
export class LifeCycleStatusService {

  private readonly statusesWithDefinedClass = STATUSES_WITH_DEFINED_CLASS;

    public mapStatusToClass(status: string): StatusClass{
      if (this.statusesWithDefinedClass.includes(status as DefinedStatusClass)) {
        const slug = status.toLowerCase().replaceAll('_', '-');
        return `status-${slug}` as StatusClassFromDefined;
      }
      return 'status-default';
    }

    /**
     * Material icon ligature of a state. ISSUED rarely persists in practice — but still gets its
     * own icon for that case.
     */
    public getStatusIcon(status: string): string {
      return STATUS_ICON_MAP[status] ?? DEFAULT_STATUS_ICON;
    }

    /** i18n key of the text of a state; a state the table does not know gets a neutral text. */
    public getStatusLabelKey(status: string): string {
      return status in STATUS_ICON_MAP
        ? `credentialManagement.statusLabel.${status}`
        : 'credentialManagement.statusLabel.unknown';
    }
}
