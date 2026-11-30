import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { IssuanceFilters, IssuanceList, IssuanceSearchCriterion, IssuanceSummary } from 'src/app/core/models/dto/issuance-query.dto';
import { IssuanceQueryService } from 'src/app/core/services/issuance-query.service';
import { CredentialListStateService, MAIN_VIEW_DEFAULT_STATUSES, MAIN_VIEW_FILTERABLE_STATUSES } from './credential-list-state.service';

const summary = (id: string): IssuanceSummary => ({
  id,
  organization_identifier: 'VATES-B00000000',
  credential_configuration_id: 'doctor.sd.1',
  life_cycle_status: 'VALID',
  created: '2026-10-01T09:10:02Z',
  updated: '2026-10-01T09:12:44Z',
});

const page = (ids: string[], nextCursor: string | null = null): IssuanceList => ({
  issuances: ids.map(summary),
  next_cursor: nextCursor,
});

describe('CredentialListStateService', () => {
  let service: CredentialListStateService;
  let calls: { kind: 'list' | 'search'; criterion?: IssuanceSearchCriterion; filters: IssuanceFilters; cursor?: string; response: Subject<IssuanceList> }[];

  const answer = (index: number, list: IssuanceList): void => {
    calls[index].response.next(list);
    calls[index].response.complete();
  };
  const fail = (index: number, status: number, type?: string): void => {
    calls[index].response.error(new HttpErrorResponse({ status, error: type ? { type } : null }));
  };

  beforeEach(() => {
    calls = [];
    TestBed.configureTestingModule({
      providers: [
        {
          provide: IssuanceQueryService,
          useValue: {
            list: (filters: IssuanceFilters, cursor?: string) => {
              const response = new Subject<IssuanceList>();
              calls.push({ kind: 'list', filters, cursor, response });
              return response;
            },
            search: (criterion: IssuanceSearchCriterion, filters: IssuanceFilters, cursor?: string) => {
              const response = new Subject<IssuanceList>();
              calls.push({ kind: 'search', criterion, filters, cursor, response });
              return response;
            },
          },
        },
      ],
    });
    service = TestBed.inject(CredentialListStateService);
  });

  it('starts idle, with nothing loaded and no request made', () => {
    const view = service.view('main');

    expect(view.phase()).toBe('idle');
    expect(view.rows()).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  describe('main view', () => {
    it('asks by default for every state but Withdrawn and Archived, without a catalogue entry', () => {
      service.reload('main');

      expect(service.view('main').phase()).toBe('loading');
      expect(calls[0].filters).toEqual({ life_cycle_status: ['DRAFT', 'ISSUED', 'VALID', 'REVOKED', 'EXPIRED'], credential_configuration_id: undefined });
      expect(calls[0].cursor).toBeUndefined();
      expect(MAIN_VIEW_DEFAULT_STATUSES).toEqual(['DRAFT', 'ISSUED', 'VALID', 'REVOKED', 'EXPIRED']);
    });

    it('offers every state but Archived in its state filter', () => {
      expect(MAIN_VIEW_FILTERABLE_STATUSES).toEqual(['DRAFT', 'WITHDRAWN', 'ISSUED', 'VALID', 'REVOKED', 'EXPIRED']);
    });

    it('shows the first page as it comes, in the order of the API', () => {
      service.reload('main');
      answer(0, page(['b', 'a'], 'c2'));

      const view = service.view('main');
      expect(view.phase()).toBe('ready');
      expect(view.rows().map(row => row.id)).toEqual(['b', 'a']);
      expect(view.nextCursor()).toBe('c2');
    });

    it('asks for the chosen states and the catalogue entry, and empties what was loaded', () => {
      service.reload('main');
      answer(0, page(['a'], 'c2'));

      service.setStatuses('main', ['VALID']);
      service.setEntry('main', 'doctor.sd.1');

      const view = service.view('main');
      expect(view.rows()).toEqual([]);
      expect(view.nextCursor()).toBeNull();
      expect(calls[2].filters).toEqual({ life_cycle_status: ['VALID'], credential_configuration_id: 'doctor.sd.1' });
      expect(view.hasActiveFilters()).toBe(true);
    });

    it('shows the withdrawn processes when Withdrawn is chosen', () => {
      service.setStatuses('main', ['WITHDRAWN']);

      expect(calls[0].filters.life_cycle_status).toEqual(['WITHDRAWN']);
    });

    it('goes back to the default view when the filters are cleared', () => {
      service.setStatuses('main', ['VALID']);
      service.setEntry('main', 'doctor.sd.1');

      service.clearFilters('main');

      expect(service.view('main').filters()).toEqual({ statuses: [], entry: null, tenant: null });
      expect(service.view('main').hasActiveFilters()).toBe(false);
      expect(calls[2].filters).toEqual({ life_cycle_status: MAIN_VIEW_DEFAULT_STATUSES, credential_configuration_id: undefined });
    });

    it('treats an empty entry as no entry', () => {
      service.setEntry('main', '');

      expect(calls[0].filters.credential_configuration_id).toBeUndefined();
      expect(service.view('main').filters().entry).toBeNull();
    });
  });

  describe('archived view', () => {
    it('asks only for Archived, whatever the state filter says, and keeps its own state', () => {
      service.setStatuses('main', ['VALID']);

      service.reload('archived');

      expect(calls[1].filters.life_cycle_status).toEqual(['ARCHIVED']);
      expect(service.view('archived').filters()).toEqual({ statuses: [], entry: null, tenant: null });
      expect(service.view('main').filters().statuses).toEqual(['VALID']);
    });
  });

  describe('"Cargar más"', () => {
    beforeEach(() => {
      service.reload('main');
      answer(0, page(['a', 'b'], 'c2'));
    });

    it('asks for the next page with the cursor of the last one and adds it below', () => {
      service.loadMore('main');

      expect(service.view('main').phase()).toBe('loadingMore');
      expect(calls[1].cursor).toBe('c2');
      expect(calls[1].filters).toEqual(calls[0].filters);

      answer(1, page(['c'], null));

      expect(service.view('main').rows().map(row => row.id)).toEqual(['a', 'b', 'c']);
      expect(service.view('main').nextCursor()).toBeNull();
    });

    it('does nothing on the last page', () => {
      service.loadMore('main');
      answer(1, page(['c'], null));

      service.loadMore('main');

      expect(calls).toHaveLength(2);
    });

    it('does not ask twice while a page is loading', () => {
      service.loadMore('main');
      service.loadMore('main');

      expect(calls).toHaveLength(2);
    });

    it('keeps what is loaded when the next page fails, and "Reintentar" asks for it again with the same cursor', () => {
      service.loadMore('main');
      fail(1, 500, 'internal_error');

      const view = service.view('main');
      expect(view.phase()).toBe('error');
      expect(view.rows().map(row => row.id)).toEqual(['a', 'b']);
      expect(view.error()?.key).toBe('credentialManagement.messages.list.internalError');

      service.retry('main');

      expect(calls[2].cursor).toBe('c2');
      answer(2, page(['c']));
      expect(view.rows().map(row => row.id)).toEqual(['a', 'b', 'c']);
      expect(view.error()).toBeNull();
    });
  });

  describe('answers that arrive out of order', () => {
    it('only shows the answer to the latest request: a new request cancels the one in flight', () => {
      service.reload('main');
      service.setStatuses('main', ['VALID']);

      expect(calls[0].response.observed).toBe(false);

      answer(1, page(['valid-only']));
      expect(service.view('main').rows().map(row => row.id)).toEqual(['valid-only']);
    });

    it('drops a next page that was in flight when a filter changes', () => {
      service.reload('main');
      answer(0, page(['a'], 'c2'));
      service.loadMore('main');

      service.setEntry('main', 'doctor.sd.1');

      expect(calls[1].response.observed).toBe(false);
      answer(2, page(['x']));
      expect(service.view('main').rows().map(row => row.id)).toEqual(['x']);
    });
  });

  describe('a first page that fails', () => {
    it('keeps the filters, shows the message of the translator and "Reintentar" asks the first page again', () => {
      service.setStatuses('main', ['VALID']);
      fail(0, 500, 'INTERNAL_SERVER_ERROR');

      const view = service.view('main');
      expect(view.phase()).toBe('error');
      expect(view.rows()).toEqual([]);
      expect(view.filters().statuses).toEqual(['VALID']);
      expect(view.error()?.key).toBe('credentialManagement.messages.list.internalError');

      service.retry('main');

      expect(calls[1].cursor).toBeUndefined();
      expect(calls[1].filters.life_cycle_status).toEqual(['VALID']);
    });

    it('flags an expired session and says so to whoever listens', () => {
      const expired = jest.fn();
      service.sessionExpired$.subscribe(expired);
      service.reload('main');
      fail(0, 401, 'authentication_error');

      expect(service.view('main').error()?.sessionExpired).toBe(true);
      expect(expired).toHaveBeenCalledTimes(1);
    });

    it('says nothing about the session for any other error', () => {
      const expired = jest.fn();
      service.sessionExpired$.subscribe(expired);
      service.reload('main');
      fail(0, 500, 'internal_error');

      expect(expired).not.toHaveBeenCalled();
    });
  });

  describe('search', () => {
    const byIdentifier: IssuanceSearchCriterion = { identifier_type: 'colegiado', identifier: '28/12345' };
    const byName: IssuanceSearchCriterion = { subject: 'garcia' };

    it('asks the search of the API, not the listing, with the filters of the view, and keeps the search in memory', () => {
      service.setStatuses('main', ['VALID']);

      service.search('main', byIdentifier);

      const call = calls[1];
      expect(call.kind).toBe('search');
      expect(call.criterion).toEqual(byIdentifier);
      expect(call.filters.life_cycle_status).toEqual(['VALID']);
      expect(call.cursor).toBeUndefined();
      expect(service.view('main').search()).toEqual(byIdentifier);
    });

    it('asks the default states of the main view when no state is chosen', () => {
      service.search('main', byName);

      expect(calls[0].filters.life_cycle_status).toEqual(MAIN_VIEW_DEFAULT_STATUSES);
    });

    it('repeats the same search with the cursor for "Cargar más"', () => {
      service.search('main', byName);
      answer(0, page(['a'], 'c2'));

      service.loadMore('main');

      expect(calls[1].kind).toBe('search');
      expect(calls[1].criterion).toEqual(byName);
      expect(calls[1].cursor).toBe('c2');
    });

    it('searches again with the new filters when a filter changes', () => {
      service.search('main', byName);

      service.setEntry('main', 'doctor.sd.1');

      expect(calls[1].kind).toBe('search');
      expect(calls[1].criterion).toEqual(byName);
      expect(calls[1].filters.credential_configuration_id).toBe('doctor.sd.1');
    });

    it('goes back to the listing with the same filters when the search is cleared', () => {
      service.setStatuses('main', ['VALID']);
      service.search('main', byName);

      service.clearSearch('main');

      expect(calls[2].kind).toBe('list');
      expect(calls[2].filters.life_cycle_status).toEqual(['VALID']);
      expect(service.view('main').search()).toBeNull();
    });

    it('keeps the search of each view apart', () => {
      service.search('main', byName);

      expect(service.view('archived').search()).toBeNull();
    });

    it('takes unknown_identifier_type as no results, not as an error', () => {
      service.search('main', byIdentifier);
      fail(0, 400, 'unknown_identifier_type');

      const view = service.view('main');
      expect(view.phase()).toBe('ready');
      expect(view.error()).toBeNull();
      expect(view.rows()).toEqual([]);
      expect(view.noResultsKey()).toBe('credentialManagement.messages.search.unknownIdentifierType');
    });

    it('forgets that answer with the next request', () => {
      service.search('main', byIdentifier);
      fail(0, 400, 'unknown_identifier_type');

      service.search('main', byName);

      expect(service.view('main').noResultsKey()).toBeNull();
    });

    it.each([
      ['rate_limited', 429, 'credentialManagement.messages.search.rateLimited'],
      ['invalid_request', 400, 'credentialManagement.messages.search.invalidRequest'],
      ['internal_error', 500, 'credentialManagement.messages.search.internalError'],
    ])('translates %s as an error of the search, keeping the search', (type, status, key) => {
      service.search('main', byName);
      fail(0, status, type);

      expect(service.view('main').error()?.key).toBe(key);
      expect(service.view('main').search()).toEqual(byName);
    });

    it('cancels a listing in flight when a search starts', () => {
      service.reload('main');

      service.search('main', byName);

      expect(calls[0].response.observed).toBe(false);
    });
  });

  // FR-15: the platform administrator filters by one tenant or sees every tenant.
  describe('tenant (platform tenant)', () => {
    it('asks every tenant until one is chosen', () => {
      service.reload('main');

      expect(calls[0].filters.tenant).toBeUndefined();
    });

    it('asks only the chosen tenant, trimmed, and counts it as an active filter', () => {
      service.setTenant('main', '  sandbox ');

      expect(calls[0].filters.tenant).toBe('sandbox');
      expect(calls[0].cursor).toBeUndefined();
      expect(service.view('main').filters().tenant).toBe('sandbox');
      expect(service.view('main').hasActiveFilters()).toBe(true);
    });

    it('sends the tenant with a search too', () => {
      service.setTenant('main', 'sandbox');

      service.search('main', { subject: 'garcia' });

      expect(calls[1].kind).toBe('search');
      expect(calls[1].filters.tenant).toBe('sandbox');
    });

    it('takes a blank tenant as every tenant', () => {
      service.setTenant('main', 'sandbox');

      service.setTenant('main', '   ');

      expect(calls[1].filters.tenant).toBeUndefined();
      expect(service.view('main').filters().tenant).toBeNull();
    });

    it('asks nothing again when the tenant does not change', () => {
      service.setTenant('main', 'sandbox');

      service.setTenant('main', 'sandbox ');

      expect(calls).toHaveLength(1);
    });

    it('goes back to every tenant when the filters are cleared', () => {
      service.setTenant('main', 'sandbox');

      service.clearFilters('main');

      expect(calls[1].filters.tenant).toBeUndefined();
    });

    it('keeps the tenant of each view apart', () => {
      service.setTenant('main', 'sandbox');
      service.reload('archived');

      expect(calls[1].filters).toEqual({ life_cycle_status: ['ARCHIVED'] });
    });
  });
});
