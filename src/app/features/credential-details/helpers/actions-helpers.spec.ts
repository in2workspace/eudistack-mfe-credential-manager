import { IssuanceLifeCycleStatus } from 'src/app/core/models/dto/issuance-query.dto';
import {
  statusHasArchiveCredentialButton,
  statusHasRevokeCredentialButton,
  statusHasWithdrawCredentialButton,
} from './actions-helpers';

describe('Credential Helpers', () => {
  describe('statusHasRevokeCredentialButton', () => {
    it('returns true for VALID', () => {
      expect(statusHasRevokeCredentialButton('VALID')).toBeTruthy();
    });

    it('returns false for DRAFT', () => {
      expect(statusHasRevokeCredentialButton('DRAFT')).toBeFalsy();
    });
  });

  describe('statusHasWithdrawCredentialButton', () => {
    it('returns true for DRAFT', () => {
      expect(statusHasWithdrawCredentialButton('DRAFT')).toBeTruthy();
    });

    it('returns false for VALID', () => {
      expect(statusHasWithdrawCredentialButton('VALID')).toBeFalsy();
    });
  });

  describe('statusHasArchiveCredentialButton', () => {
    const terminalStatuses: IssuanceLifeCycleStatus[] = [
      'WITHDRAWN',
      'REVOKED',
      'EXPIRED',
    ];
    // The states of the query API contract that do not offer Archive (FR-07), Archived included.
    const nonTerminalStatuses: IssuanceLifeCycleStatus[] = [
      'DRAFT',
      'VALID',
      'ISSUED',
      'ARCHIVED',
    ];

    it.each(terminalStatuses)(
      'returns true for terminal status %s',
      (status) => {
        expect(statusHasArchiveCredentialButton(status)).toBeTruthy();
      },
    );

    it.each(nonTerminalStatuses)(
      'returns false for non-terminal status %s',
      (status) => {
        expect(statusHasArchiveCredentialButton(status)).toBeFalsy();
      },
    );
  });
});