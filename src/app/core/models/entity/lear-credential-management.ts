export const STATUSES_WITH_DEFINED_CLASS = [
    'VALID',
    'DRAFT',
    'EXPIRED',
    'REVOKED',
    'WITHDRAWN',
    'ARCHIVED'
  ] as const;

export type DefinedStatusClass = typeof STATUSES_WITH_DEFINED_CLASS[number];

// This creates types 'X_Y' to 'status-x-y"; it used to create status classes from status
export type ToSlug<S extends string> =
  S extends `${infer Head}_${infer Tail}`
    ? `${Lowercase<Head>}-${ToSlug<Tail>}`
    : Lowercase<S>;

export type StatusClassFromDefined = `status-${ToSlug<DefinedStatusClass>}`;

export type StatusClass = StatusClassFromDefined | 'status-default';

/** A single checkbox option offered by a `FilterDropdownComponent` instance. */
export interface FilterOption {
  value: string;
  label: string;
}

/**
 * Material icon ligature shown per status, in the list and in the detail panel. One icon per status: ISSUED
 * is included for completeness even though it is normally transient (see LifeCycleStatusService.getStatusIcon doc).
 */
export const STATUS_ICON_MAP: Record<string, string> = {
  DRAFT: 'edit',
  ISSUED: 'outbound',
  VALID: 'verified',
  EXPIRED: 'warning',
  REVOKED: 'warning',
  WITHDRAWN: 'do_not_disturb_on',
  ARCHIVED: 'delete_forever',
};

export const DEFAULT_STATUS_ICON = 'help_outline';
