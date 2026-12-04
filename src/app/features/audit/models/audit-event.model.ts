import { AUDIT_RESULTS } from '../constants/audit-catalogue.constants';

export type AuditResult = (typeof AUDIT_RESULTS)[number];

export interface AuditActor {
  kind: string;
  id: string;
  name?: string;
  email?: string;
  organization?: string;
}

/** The fields of an audit event the listing shows (`AuditEvent` of the audit API). */
export interface AuditEvent {
  event_id: string;
  event_type: string;
  occurred_at: string;
  organization?: string;
  actor: AuditActor;
  /** `<kind>:<id>`. */
  resource: string;
  result: string;
  reason?: string;
}

export interface AuditEventsPage {
  events: AuditEvent[];
  next_cursor: string | null;
}

export interface AuditPeriod {
  from: Date;
  to: Date;
}

/**
 * What one listing asks the API: the period and the filters the API resolves (design EUD-331 AD-3). The cursor of
 * the API belongs to it, so every next page is asked with the very same query.
 */
export interface AuditQuery {
  period: AuditPeriod;
  /** Exact `actor.id`, sent as `actor_id`. */
  actorId?: string;
  /** Catalogue event types, sent as `event_type`. Empty: every type. */
  eventTypes: readonly string[];
}

/** The query filters by actor or by event type, besides the period. */
export const hasFilters = (query: AuditQuery): boolean => !!query.actorId || query.eventTypes.length > 0;
