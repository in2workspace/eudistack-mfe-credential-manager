import { Component, computed, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { MatButton } from '@angular/material/button';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { AuthService } from 'src/app/core/services/auth.service';
import { LocalizedDatePipe } from 'src/app/shared/pipes/localized-date.pipe';
import { SkeletonLoaderComponent } from 'src/app/shared/components/skeleton-loader/skeleton-loader.component';
import { AUDIT_EVENT_CATEGORIES } from './constants/audit-catalogue.constants';
import { AuditErrorMessage, toAuditErrorMessage } from './helpers/audit-error.helpers';
import {
  actorKindKey, actorLabel, categoryKey, eventTypeKey, reasonKey, resourceLabel, resultKey
} from './helpers/audit-labels.helpers';
import {
  AUDIT_MAX_PERIOD_DAYS, defaultAuditPeriod, oldestAuditDateValue, periodFromDates, toDateInputValue,
  validateAuditPeriod
} from './helpers/audit-period.helpers';
import { AuditEvent, AuditQuery } from './models/audit-event.model';
import { AuditEventsService } from './services/audit-events.service';

/**
 * Query of the tenant's audit (PRD EUD-331 0.3, design 1.0): the events of the last 30 days, newest first,
 * with another period, the actor and the event types to choose, and the next page while the API reports more.
 *
 * It decides nothing about scope, limits or volume and filters nothing itself: the audit API does, and its
 * errors are shown here (the error interceptor stays out of `/audit`). Access is `auditAccessGuard`'s.
 */
@Component({
  selector: 'app-audit',
  imports: [LocalizedDatePipe, MatButton, MatSelectModule, SkeletonLoaderComponent, TranslatePipe],
  templateUrl: './audit.component.html',
  styleUrl: './audit.component.scss'
})
export class AuditComponent implements OnInit {
  protected readonly fromDate = signal('');
  protected readonly toDate = signal('');
  /** Event types chosen in the filter; applied with «Consultar» (design AD-3). */
  protected readonly selectedTypes = signal<string[]>([]);
  /**
   * The query of the listing on screen. The API's cursor belongs to it, so every next page is asked with this
   * very query and not with what the controls hold now (design AD-3).
   */
  protected readonly activeQuery = signal<AuditQuery | null>(null);
  protected readonly events = signal<AuditEvent[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal<AuditErrorMessage | null>(null);
  /** A query has finished at least once: before that there is nothing to call empty. */
  protected readonly searched = signal(false);

  protected readonly maxPeriodDays = AUDIT_MAX_PERIOD_DAYS;
  protected readonly todayValue = toDateInputValue(new Date());
  protected readonly oldestValue = oldestAuditDateValue(new Date());
  protected readonly periodError = computed(() => {
    const now = new Date();
    const period = periodFromDates(this.fromDate(), this.toDate(), now);
    return period ? validateAuditPeriod(period, now) : 'invalid';
  });

  protected readonly categories = AUDIT_EVENT_CATEGORIES;
  protected readonly categoryKey = categoryKey;
  protected readonly eventTypeKey = eventTypeKey;
  protected readonly resultKey = resultKey;
  protected readonly reasonKey = reasonKey;
  protected readonly actorKindKey = actorKindKey;
  protected readonly actorLabel = actorLabel;
  protected readonly resourceLabel = resourceLabel;

  private readonly auditEvents = inject(AuditEventsService);
  private readonly authService = inject(AuthService);
  private readonly fromInput = viewChild<ElementRef<HTMLInputElement>>('fromInput');

  /**
   * Number of the last request asked. An answer to an earlier one is dropped, so it never overwrites the listing
   * of a later query (risk of design §7, EC-05).
   */
  private lastRequest = 0;

  public ngOnInit(): void {
    const period = defaultAuditPeriod(new Date());
    this.fromDate.set(toDateInputValue(period.from));
    this.toDate.set(toDateInputValue(period.to));
    void this.load({ period, eventTypes: [] });
  }

  protected onDateChange(field: 'from' | 'to', event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    (field === 'from' ? this.fromDate : this.toDate).set(value);
  }

  protected onTypesChange(types: string[]): void {
    this.selectedTypes.set(types);
  }

  /** Period and filters of the controls, together, in one request (design AD-3). */
  protected consult(): void {
    const now = new Date();
    const period = periodFromDates(this.fromDate(), this.toDate(), now);
    if (!period || validateAuditPeriod(period, now) || this.loading()) {
      return;
    }
    void this.load({ period, eventTypes: [...this.selectedTypes()] });
  }

  protected changePeriod(): void {
    this.fromInput()?.nativeElement.focus();
  }

  protected login(): void {
    this.authService.login();
  }

  /** The next page is added to the rows already shown: there is no way back to a page that was replaced. */
  protected async loadMore(): Promise<void> {
    const cursor = this.nextCursor();
    const query = this.activeQuery();
    if (!cursor || !query || this.loading()) {
      return;
    }
    const request = this.startRequest();
    try {
      const page = await firstValueFrom(this.auditEvents.list(query, cursor));
      if (request === this.lastRequest) {
        this.events.update(shown => [...shown, ...page.events]);
        this.nextCursor.set(page.next_cursor);
      }
    } catch (error) {
      if (request === this.lastRequest) {
        this.error.set(toAuditErrorMessage(error));
      }
    } finally {
      if (request === this.lastRequest) {
        this.loading.set(false);
      }
    }
  }

  /** First page of a query, which becomes the active one. */
  private async load(query: AuditQuery): Promise<void> {
    this.activeQuery.set(query);
    const request = this.startRequest();
    try {
      const page = await firstValueFrom(this.auditEvents.list(query));
      if (request === this.lastRequest) {
        this.events.set(page.events);
        this.nextCursor.set(page.next_cursor);
      }
    } catch (error) {
      if (request === this.lastRequest) {
        this.events.set([]);
        this.nextCursor.set(null);
        this.error.set(toAuditErrorMessage(error));
      }
    } finally {
      if (request === this.lastRequest) {
        this.loading.set(false);
        this.searched.set(true);
      }
    }
  }

  private startRequest(): number {
    this.loading.set(true);
    this.error.set(null);
    return ++this.lastRequest;
  }
}
