import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AttestationCatalogService } from './attestation-catalog.service';
import { TenantService } from './tenant.service';

const SERVER_URL = 'https://sandbox.dev.eudistack.net/issuer';
const CATALOG_URL = `${SERVER_URL}/api/v1/attestation-catalog`;

describe('AttestationCatalogService', () => {
  let service: AttestationCatalogService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: TenantService, useValue: { serverUrl: SERVER_URL } },
      ],
    });
    service = TestBed.inject(AttestationCatalogService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  const namesFor = (body: object, status = 200): string[] | undefined => {
    let names: string[] | undefined;
    service.searchIdentifierNames().subscribe(result => (names = result));
    const request = http.expectOne(CATALOG_URL);
    expect(request.request.method).toBe('GET');
    if (status === 200) {
      request.flush(body);
    } else {
      request.flush(body, { status, statusText: 'Error' });
    }
    return names;
  };

  it('gives the union of the search identifiers of every entry, each name once, in catalogue order', () => {
    const names = namesFor([
      { credential_configuration_id: 'doctor.sd.1', search_identifiers: [{ name: 'colegiado', field: ['n'] }, { name: 'dni', field: ['d'] }] },
      { credential_configuration_id: 'nurse.sd.1', search_identifiers: [{ name: 'dni', field: ['d'] }] },
      { credential_configuration_id: 'label.w3c.1' },
    ]);

    expect(names).toEqual(['colegiado', 'dni']);
  });

  it('gives an empty list when no entry declares a search identifier', () => {
    expect(namesFor([{ credential_configuration_id: 'label.w3c.1', search_identifiers: [] }])).toEqual([]);
  });

  it('gives an empty list, without failing, when the catalogue cannot be read', () => {
    expect(namesFor({ type: 'internal_error' }, 500)).toEqual([]);
  });

  it('gives an empty list when the answer is not a list', () => {
    expect(namesFor({ unexpected: true })).toEqual([]);
  });
});
