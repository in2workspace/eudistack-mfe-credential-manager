import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { issuanceActionSuccessKey, IssuanceOperation, toIssuanceMessage } from './issuance-query-error.helpers';

const problem = (status: number, type?: string): HttpErrorResponse =>
  new HttpErrorResponse({
    status,
    error: type === undefined ? null : { type, title: 'title', status, detail: 'text written for integrators', instance: '/x' },
    headers: new HttpHeaders(),
  });

const key = (suffix: string): string => `credentialManagement.messages.${suffix}`;

describe('toIssuanceMessage', () => {
  describe('session expired, in every operation', () => {
    const operations: IssuanceOperation[] = ['list', 'search', 'detail', 'withdraw', 'archive'];

    it.each(operations.flatMap(operation => [
      [operation, 'invalid_token'],
      [operation, 'authentication_required'],
      [operation, 'authentication_error'],
    ]))('%s with %s', (operation, type) => {
      const result = toIssuanceMessage(operation as IssuanceOperation, problem(401, type));

      expect(result).toEqual({ key: key('sessionExpired'), sessionExpired: true, refreshDetail: false, noResults: false });
    });

    it.each(operations)('%s with any 401, even without a body', operation => {
      expect(toIssuanceMessage(operation, problem(401)).sessionExpired).toBe(true);
    });
  });

  describe('list', () => {
    it.each([
      ['internal_error', 500],
      ['INTERNAL_SERVER_ERROR', 500],
      ['rate_limited', 429],
      ['insufficient_permission', 403],
      ['invalid_request', 400],
      [undefined, 0],
    ])('answers %s (%s) with the internal error message of the listing', (type, status) => {
      expect(toIssuanceMessage('list', problem(status as number, type as string | undefined))).toEqual({
        key: key('list.internalError'), sessionExpired: false, refreshDetail: false, noResults: false,
      });
    });
  });

  describe('search', () => {
    it('presents unknown_identifier_type as no results, not as an error', () => {
      expect(toIssuanceMessage('search', problem(400, 'unknown_identifier_type'))).toEqual({
        key: key('search.unknownIdentifierType'), sessionExpired: false, refreshDetail: false, noResults: true,
      });
    });

    it.each([
      ['rate_limited', 429, 'search.rateLimited'],
      [undefined, 429, 'search.rateLimited'],
      ['invalid_request', 400, 'search.invalidRequest'],
      ['internal_error', 500, 'search.internalError'],
      ['INTERNAL_SERVER_ERROR', 500, 'search.internalError'],
      ['tenant_not_resolved', 403, 'search.internalError'],
      [undefined, 0, 'search.internalError'],
    ])('answers %s (%s) with %s', (type, status, expected) => {
      const result = toIssuanceMessage('search', problem(status as number, type as string | undefined));

      expect(result.key).toBe(key(expected as string));
      expect(result.noResults).toBe(false);
    });
  });

  describe('detail', () => {
    it.each([
      ['internal_error', 500],
      ['issuance_not_found', 404],
      ['invalid_request', 400],
      ['rate_limited', 429],
    ])('answers %s (%s) with the internal error message of the detail', (type, status) => {
      expect(toIssuanceMessage('detail', problem(status, type)).key).toBe(key('detail.internalError'));
    });
  });

  describe.each(['withdraw', 'archive'] as const)('%s', action => {
    it.each([
      ['already_withdrawn', 409],
      ['already_archived', 409],
    ])('answers %s with "already done" and refreshes the detail', (type, status) => {
      expect(toIssuanceMessage(action, problem(status, type))).toEqual({
        key: key('actions.alreadyDone'), sessionExpired: false, refreshDetail: true, noResults: false,
      });
    });

    it.each([
      ['not_withdrawable', 409],
      ['not_archivable', 409],
    ])('answers %s with "no longer allowed" and refreshes the detail', (type, status) => {
      expect(toIssuanceMessage(action, problem(status, type))).toEqual({
        key: key('actions.notAllowed'), sessionExpired: false, refreshDetail: true, noResults: false,
      });
    });

    it.each([
      ['insufficient_permission', 403],
      ['issuance_not_found', 404],
      ['tenant_mismatch', 403],
      ['tenant_not_resolved', 403],
    ])('answers %s with "you cannot" and keeps the detail', (type, status) => {
      const result = toIssuanceMessage(action, problem(status, type));

      expect(result.key).toBe(key('actions.forbidden'));
      expect(result.refreshDetail).toBe(false);
    });

    it.each([
      ['rate_limited', 429],
      [undefined, 429],
    ])('answers %s (%s) with "try again later"', (type, status) => {
      expect(toIssuanceMessage(action, problem(status, type)).key).toBe(key('actions.retryLater'));
    });

    it.each([
      ['invalid_credential_status_transition', 409],
      ['internal_error', 500],
      ['INTERNAL_SERVER_ERROR', 500],
      [undefined, 0],
    ])('answers %s (%s) with the generic message and keeps the detail', (type, status) => {
      const result = toIssuanceMessage(action, problem(status as number, type as string | undefined));

      expect(result.key).toBe(key('actions.generic'));
      expect(result.refreshDetail).toBe(false);
    });
  });

  it('gives the generic message of the operation for something that is not an HTTP error', () => {
    expect(toIssuanceMessage('list', new Error('boom')).key).toBe(key('list.internalError'));
    expect(toIssuanceMessage('archive', 'boom').key).toBe(key('actions.generic'));
  });

  it('never uses the text the API writes', () => {
    const result = toIssuanceMessage('withdraw', problem(403, 'insufficient_permission'));

    expect(JSON.stringify(result)).not.toContain('integrators');
  });
});

describe('issuanceActionSuccessKey', () => {
  it('has one message per action', () => {
    expect(issuanceActionSuccessKey('withdraw')).toBe(key('actions.withdrawn'));
    expect(issuanceActionSuccessKey('archive')).toBe(key('actions.archived'));
  });
});
