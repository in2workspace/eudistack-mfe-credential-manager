import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, of } from 'rxjs';
import { API_PATH } from '../constants/api-paths.constants';
import { TenantService } from './tenant.service';

/** The part of a catalogue entry (`GET /api/v1/attestation-catalog`) the attestation section reads. */
interface CatalogEntrySearchIdentifiers {
  credential_configuration_id: string;
  search_identifiers?: { name: string }[];
}

/**
 * Reads the attestation catalogue of the tenant for the search identifiers its entries declare
 * (design EUD-303 AD-7). The catalogue used by issuance and settings is a different service and does not
 * change here.
 */
@Injectable({ providedIn: 'root' })
export class AttestationCatalogService {
  private readonly http = inject(HttpClient);
  private readonly tenantService = inject(TenantService);

  /**
   * The search identifiers declared by the entries of the tenant, each name once, in catalogue order.
   * When the catalogue cannot be read the list is empty: the section then offers no search by identifier
   * and keeps the search by name and the filters (AD-7).
   */
  public searchIdentifierNames(): Observable<string[]> {
    return this.http
      .get<CatalogEntrySearchIdentifiers[]>(`${this.tenantService.serverUrl}${API_PATH.ATTESTATION_CATALOG}`)
      .pipe(
        map(entries => {
          const names = (Array.isArray(entries) ? entries : [])
            .flatMap(entry => entry.search_identifiers ?? [])
            .map(identifier => identifier.name)
            .filter((name): name is string => typeof name === 'string' && name.length > 0);
          return [...new Set(names)];
        }),
        catchError(() => of([]))
      );
  }
}
