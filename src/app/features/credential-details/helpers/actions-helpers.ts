import { IssuanceLifeCycleStatus } from 'src/app/core/models/dto/issuance-query.dto';

/** The actions the detail offers for each state (PRD EUD-303 FR-07; revocation: EUD-248). */
const statusHasRevokeCredentialButtonSet = new Set<IssuanceLifeCycleStatus>(['VALID']);
const statusHasWithdrawCredentialButtonSet = new Set<IssuanceLifeCycleStatus>(['DRAFT']);
const statusHasArchiveCredentialButtonSet = new Set<IssuanceLifeCycleStatus>(['WITHDRAWN', 'REVOKED', 'EXPIRED']);

export function statusHasRevokeCredentialButton(status: IssuanceLifeCycleStatus): boolean {
    return statusHasRevokeCredentialButtonSet.has(status);
}

export function statusHasWithdrawCredentialButton(status: IssuanceLifeCycleStatus): boolean {
    return statusHasWithdrawCredentialButtonSet.has(status);
}

export function statusHasArchiveCredentialButton(status: IssuanceLifeCycleStatus): boolean {
    return statusHasArchiveCredentialButtonSet.has(status);
}
