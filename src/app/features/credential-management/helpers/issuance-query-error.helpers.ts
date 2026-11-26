import { HttpErrorResponse } from '@angular/common/http';

/** The calls of the attestation section whose answers reach the administrator as a message. */
export type IssuanceOperation = 'list' | 'search' | 'detail' | 'withdraw' | 'archive';

export type IssuanceAction = Extract<IssuanceOperation, 'withdraw' | 'archive'>;

export interface IssuanceMessage {
  /** i18n key of the message. */
  key: string;
  /** The session is no longer valid: the section sends the person to sign in again. */
  sessionExpired: boolean;
  /** The process changed under the action: the panel reads the detail again (`already_*`, `not_*`). */
  refreshDetail: boolean;
  /** Not an error for the person: the search has no results and the list shows it as an empty state. */
  noResults: boolean;
}

const PREFIX = 'credentialManagement.messages.';

const message = (key: string, flags: Partial<Omit<IssuanceMessage, 'key'>> = {}): IssuanceMessage => ({
  key: PREFIX + key,
  sessionExpired: false,
  refreshDetail: false,
  noResults: false,
  ...flags,
});

const SESSION_EXPIRED = message('sessionExpired', { sessionExpired: true });

/** Types that mean the token is missing or no longer valid. `authentication_error` is what the issuer answers today without a token. */
const SESSION_TYPES = new Set(['invalid_token', 'authentication_required', 'authentication_error']);

const NO_ACCESS_TYPES = new Set(['insufficient_permission', 'issuance_not_found', 'tenant_mismatch', 'tenant_not_resolved']);

/**
 * The message for an error of the query API or of the withdraw and archive actions: the RFC 9457 `type`
 * decides (PRD EUD-303 §5, design AD-4), with the status as the fallback for 401 and 429. A type the table does
 * not know gets the generic message of its operation: for the listing, the search and the detail that is the
 * `internal_error` one. The `detail` and the `violations` of the API are never shown.
 */
export function toIssuanceMessage(operation: IssuanceOperation, error: unknown): IssuanceMessage {
  const response = error instanceof HttpErrorResponse ? error : null;
  const rawType: unknown = response?.error?.type;
  const type = typeof rawType === 'string' ? rawType : undefined;

  if ((type && SESSION_TYPES.has(type)) || response?.status === 401) {
    return SESSION_EXPIRED;
  }
  const rateLimited = type === 'rate_limited' || (type === undefined && response?.status === 429);

  switch (operation) {
    case 'search':
      return searchMessage(type, rateLimited);
    case 'withdraw':
    case 'archive':
      return actionMessage(type, rateLimited);
    case 'list':
      return message('list.internalError');
    case 'detail':
      return message('detail.internalError');
  }
}

/** The message shown in the panel when the API accepts the action (204). */
export function issuanceActionSuccessKey(action: IssuanceAction): string {
  return PREFIX + (action === 'withdraw' ? 'actions.withdrawn' : 'actions.archived');
}

function searchMessage(type: string | undefined, rateLimited: boolean): IssuanceMessage {
  if (rateLimited) {
    return message('search.rateLimited');
  }
  switch (type) {
    case 'unknown_identifier_type':
      return message('search.unknownIdentifierType', { noResults: true });
    case 'invalid_request':
      return message('search.invalidRequest');
    default:
      return message('search.internalError');
  }
}

function actionMessage(type: string | undefined, rateLimited: boolean): IssuanceMessage {
  if (rateLimited) {
    return message('actions.retryLater');
  }
  if (type && NO_ACCESS_TYPES.has(type)) {
    return message('actions.forbidden');
  }
  switch (type) {
    case 'already_withdrawn':
    case 'already_archived':
      return message('actions.alreadyDone', { refreshDetail: true });
    case 'not_withdrawable':
    case 'not_archivable':
      return message('actions.notAllowed', { refreshDetail: true });
    default:
      // Includes the 409 `invalid_credential_status_transition` the issuer answers until the issuance management
      // API returns the four codes above (open point of the order): generic message, the detail stays as it was.
      return message('actions.generic');
  }
}
