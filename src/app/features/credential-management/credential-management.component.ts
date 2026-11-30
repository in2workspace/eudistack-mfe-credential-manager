import { AfterViewInit, Component, OnInit, inject, DestroyRef, ElementRef, NgZone, computed, signal } from '@angular/core';
import { MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell, MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow } from '@angular/material/table';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive } from '@angular/router';
import { Location } from '@angular/common';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import {
  CredentialDetailsDrawerComponent,
  CredentialDetailsDrawerData,
} from '../credential-details/credential-details-drawer/credential-details-drawer.component';
import { CredentialActionsService } from '../credential-details/services/credential-actions.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { MatSelectModule } from '@angular/material/select';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { distinctUntilChanged, map, take } from 'rxjs';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { MatIcon } from '@angular/material/icon';
import { FilterOption } from 'src/app/core/models/entity/lear-credential-management';
import { LifeCycleStatusService } from 'src/app/shared/services/life-cycle-status.service';
import { RoleType } from 'src/app/core/models/enums/auth-rol-type.enum';
import { LocalizedDatePipe } from 'src/app/shared/pipes/localized-date.pipe';
import { SkeletonLoaderComponent } from 'src/app/shared/components/skeleton-loader/skeleton-loader.component';
import { FilterDropdownComponent } from 'src/app/shared/components/filter-dropdown/filter-dropdown.component';
import { IssuanceLifeCycleStatus, IssuanceSearchCriterion, IssuanceSummary } from 'src/app/core/models/dto/issuance-query.dto';
import { CredentialIssuerMetadataService } from 'src/app/core/services/credential-issuer-metadata.service';
import { AttestationCatalogService } from 'src/app/core/services/attestation-catalog.service';
import { SessionExpiryService } from 'src/app/core/services/session-expiry.service';
import { IssuanceSearchComponent } from './components/issuance-search/issuance-search.component';
import { entryDisplayNames } from './helpers/entry-names.helpers';
import {
  CredentialListStateService,
  IssuanceListMode,
  MAIN_VIEW_FILTERABLE_STATUSES,
} from './services/credential-list-state.service';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Answers to a search that a second identical request would only repeat: the person changes the search. */
const NOT_RETRYABLE_KEYS = new Set([
  'credentialManagement.messages.search.rateLimited',
  'credentialManagement.messages.search.invalidRequest',
]);

/** History state of a drawer entry the list pushed itself, so the list entry sits right below it. */
interface DrawerHistoryState {
  openedFromList?: boolean;
}

/**
 * The attestation section of the administration portal (PRD EUD-303): one page of the query API at a time,
 * with "Cargar más", and the filters resolved by the API. The filters and the loaded pages live in
 * `CredentialListStateService`, in memory only (design AD-2).
 */
@Component({
    selector: 'app-credential-management',
    templateUrl: './credential-management.component.html',
    styleUrls: ['./credential-management.component.scss'],
    imports: [
        MatButtonModule,
        MatTable,
        MatColumnDef,
        MatFormFieldModule,
        MatInputModule,
        MatHeaderCellDef,
        MatHeaderCell,
        MatIcon,
        MatCellDef,
        MatCell,
        MatHeaderRowDef,
        MatHeaderRow,
        MatRowDef,
        MatRow,
        MatTooltipModule,
        MatSelectModule,
        MatProgressSpinnerModule,
        LocalizedDatePipe,
        TranslatePipe,
        SkeletonLoaderComponent,
        FilterDropdownComponent,
        IssuanceSearchComponent,
        RouterLink,
        RouterLinkActive,
    ],
})
export class CredentialManagementComponent implements OnInit, AfterViewInit {
  /** The main view or the archived one, fixed by the route (design EUD-303 AD-6). */
  protected readonly mode: IssuanceListMode =
    inject(ActivatedRoute).snapshot?.data?.['mode'] === 'archived' ? 'archived' : 'main';
  protected readonly isArchived = this.mode === 'archived';

  private readonly authService = inject(AuthService);
  private readonly listState = inject(CredentialListStateService);
  private readonly metadataService = inject(CredentialIssuerMetadataService);
  private readonly attestationCatalog = inject(AttestationCatalogService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly credentialActions = inject(CredentialActionsService);
  private readonly sessionExpiry = inject(SessionExpiryService);
  /** The expiry repeated right after an automatic sign-in: the alert offers the sign-in as a button. */
  public readonly manualSignIn = this.sessionExpiry.manualSignIn;
  private readonly statusService = inject(LifeCycleStatusService);
  private readonly translate = inject(TranslateService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly currentLang = toSignal(
    this.translate.onLangChange.pipe(map(event => event.lang)),
    { initialValue: this.translate.currentLang }
  );

  protected readonly view = this.listState.view(this.mode);
  public readonly rows = this.view.rows;
  public readonly filters = this.view.filters;
  public readonly error = this.view.error;
  public readonly search = this.view.search;
  /** Search identifiers the catalogue entries of the tenant declare; empty until read, or when it cannot be (AD-7). */
  public readonly identifierTypes = signal<string[]>([]);

  public readonly isLoading = computed(() => ['idle', 'loading'].includes(this.view.phase()));
  public readonly isLoadingMore = computed(() => this.view.phase() === 'loadingMore');
  public readonly canLoadMore = computed(() => !!this.view.nextCursor() && this.view.phase() === 'ready');
  public readonly hasActiveFilters = this.view.hasActiveFilters;

  private readonly isEmptyPage = computed(() => this.view.phase() === 'ready' && this.rows().length === 0);
  /** Nothing in the scope at all: no filter, no search and the first page came back empty (FR-12). */
  public readonly isEmptyOrigin = computed(() => this.isEmptyPage() && !this.hasActiveFilters() && !this.search());
  /** The filters leave nothing: shown as an empty state with "Quitar filtros", never as an error (FR-12). */
  public readonly isEmptyFiltered = computed(() => this.isEmptyPage() && this.hasActiveFilters() && !this.search());
  /**
   * A search with no results, said with the message of PRD §5 that fits and never as an error (FR-12, FR-13,
   * FR-14). The searched value is never part of it.
   */
  public readonly emptySearchKey = computed<string | null>(() => {
    const search = this.search();
    if (!this.isEmptyPage() || !search) return null;
    return this.view.noResultsKey()
      ?? ('subject' in search ? 'credentialManagement.messages.search.noMatchName' : 'credentialManagement.messages.search.noMatchIdentifier');
  });
  /** "Reintentar" only where repeating the same request can help: not for a rejected search or an expired session. */
  public readonly canRetry = computed(() => {
    const error = this.error();
    return !!error && !error.sessionExpired && !NOT_RETRYABLE_KEYS.has(error.key);
  });

  public readonly canWrite = computed(() => this.authService.roleType() !== RoleType.SYSADMIN_READONLY);
  /**
   * The platform administrator in the platform tenant, recognised by the read-only role `/api/v1/me` gives
   * (design EUD-303 §8): every tenant, read only, search by name only (FR-15).
   */
  public readonly isPlatform = computed(() => this.authService.roleType() === RoleType.SYSADMIN_READONLY);
  /** The scope spans several organizations (FR-02): `/api/v1/me` does not say it, so TENANT_ADMIN of a multi_org tenant. */
  public readonly isAdminOrganizationIdentifier = computed(() =>
    this.authService.roleType() === RoleType.TENANT_ADMIN && this.authService.tenantType() === 'multi_org'
  );
  protected readonly hasTenantColumn = computed(() => this.isPlatform() || this.rows().some(row => !!row.tenant));

  public readonly displayedColumns = computed<string[]>(() => {
    const columns: string[] = [];
    if (this.hasTenantColumn()) columns.push('tenant');
    if (this.isAdminOrganizationIdentifier()) columns.push('organization');
    columns.push('entry', 'subject', 'status', 'delivery', 'validity', 'created', 'action');
    return columns;
  });

  public readonly statusOptions = computed<FilterOption[]>(() => {
    this.currentLang();
    return MAIN_VIEW_FILTERABLE_STATUSES.map(status => ({
      value: status,
      label: this.translate.instant(this.statusService.getStatusLabelKey(status)),
    }));
  });
  public readonly selectedStatuses = computed<string[]>(() => [...this.filters().statuses]);
  public readonly statusFilterLabel = computed(() =>
    this.filters().statuses.length ? 'credentialManagement.listFilters.status' : 'credentialManagement.listFilters.statusDefault'
  );

  /** The name of each catalogue entry of the tenant, from the issuer metadata and told apart when shared (AD-7). */
  private readonly entryNames = computed<Map<string, string>>(() => {
    const lang = this.currentLang();
    return entryDisplayNames(
      this.metadataService.getAllConfigurations() ?? {},
      id => this.metadataService.getDisplayName(id, lang),
    );
  });

  /** The catalogue entries of the tenant, by their name (AD-7). */
  public readonly entryOptions = computed<FilterOption[]>(() =>
    [...this.entryNames()]
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label))
  );

  private drawerRef?: MatDialogRef<CredentialDetailsDrawerComponent>;

  public ngOnInit() {
    this.signInAgainWhenTheSessionExpires();
    // The catalogue of each tenant is only read from that tenant: the platform shows the technical id of each
    // entry and searches by name only, so it reads neither the catalogue nor the metadata here (AD-7, FR-15).
    if (!this.isPlatform()) {
      this.loadMetadata();
      this.loadSearchIdentifiers();
    }
    this.listState.reload(this.mode);
    this.syncDrawerWithUrl();
    this.refreshOnCredentialAction();
  }

  public ngAfterViewInit(): void {
    this.pinTableHeaderOnScroll();
  }

  public navigateToCreateCredential(): void {
    void this.router.navigate(['/organization/credentials/create']);
  }

  public navigateToCreateCredentialOnBehalf(): void {
    const route = this.isAdminOrganizationIdentifier()
      ? ['/organization/credentials/create-on-behalf']
      : ['/organization/credentials/create'];

    void this.router.navigate(route);
  }

  public openCredentialDetails(issuance: IssuanceSummary): void {
    if (!issuance.id) return;

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { id: issuance.id },
      queryParamsHandling: 'merge',
      state: { openedFromList: true } satisfies DrawerHistoryState,
    });
  }

  public onStatusFilterChange(values: string[]): void {
    this.listState.setStatuses(this.mode, values as IssuanceLifeCycleStatus[]);
  }

  public onEntryFilterChange(entry: string | null): void {
    this.listState.setEntry(this.mode, entry);
  }

  /** Applied on Enter or when the field loses the focus; blank means every tenant (decision D2 of the plan). */
  public onTenantFilterChange(tenant: string): void {
    this.listState.setTenant(this.mode, tenant);
  }

  public onSearch(criterion: IssuanceSearchCriterion): void {
    this.listState.search(this.mode, criterion);
  }

  public onSearchCleared(): void {
    this.listState.clearSearch(this.mode);
  }

  public clearFilters(): void {
    this.listState.clearFilters(this.mode);
  }

  public loadMore(): void {
    this.listState.loadMore(this.mode);
  }

  public retry(): void {
    this.listState.retry(this.mode);
  }

  /** An entry by the name of the metadata; from the platform, by its technical id (FR-15). */
  public entryLabel(configId: string): string {
    if (this.isPlatform()) return configId;
    return this.entryNames().get(configId) ?? configId;
  }

  public getStatusIcon(status: string): string {
    return this.statusService.getStatusIcon(status);
  }

  public getStatusClass(status: string): string {
    return this.statusService.mapStatusToClass(status);
  }

  public getStatusLabelKey(status: string): string {
    return this.statusService.getStatusLabelKey(status);
  }

  /** An expired session shows its message for a moment and then goes to sign in again, once (PRD §5, AC-16). */
  private signInAgainWhenTheSessionExpires(): void {
    this.listState.sessionExpired$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.sessionExpiry.expired());
  }

  /** The sign-in offered as a button when the expiry repeats right after an automatic one. */
  public signIn(): void {
    this.sessionExpiry.signIn();
  }

  private loadSearchIdentifiers(): void {
    this.attestationCatalog.searchIdentifierNames()
      .pipe(take(1), takeUntilDestroyed(this.destroyRef))
      .subscribe(names => this.identifierTypes.set(names));
  }

  private loadMetadata(): void {
    if (this.metadataService.getAllConfigurations()) return;
    this.metadataService.loadMetadata().pipe(take(1)).subscribe();
  }

  /** After an action the list asks again for its first page with the same filters (design AD-5). */
  private refreshOnCredentialAction(): void {
    this.credentialActions.actionCompleted$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.listState.reload(this.mode));
  }

  private syncDrawerWithUrl(): void {
    this.route.queryParamMap
      .pipe(
        map(params => params.get('id')),
        distinctUntilChanged(),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe(id => (id ? this.openDrawer(id) : this.closeDrawer()));
  }

  private openDrawer(procedureId: string): void {
    if (this.drawerRef) return;
    if (!UUID_PATTERN.test(procedureId)) {
      this.clearDrawerQueryParam();
      return;
    }

    const data: CredentialDetailsDrawerData = { procedureId, readOnly: this.mode === 'archived' };

    // A withdraw or archive done in the panel is shown in the list once the panel closes: the first page is asked
    // again with the same filters, so the process lands where it belongs (design EUD-303 AD-5).
    let changedByAction = false;
    const changes = this.credentialActions.issuanceChanged$.subscribe(() => (changedByAction = true));

    this.drawerRef = this.dialog.open<CredentialDetailsDrawerComponent, CredentialDetailsDrawerData>(
      CredentialDetailsDrawerComponent,
      {
        data,
        autoFocus: false,
        ariaLabelledBy: 'drawer-title',
        width: 'min(560px, 100vw)',
        maxHeight: '100vh',
        panelClass: 'credential-details-drawer',
      }
    );

    this.drawerRef
      .afterClosed()
      .pipe(take(1))
      .subscribe(() => {
        changes.unsubscribe();
        this.drawerRef = undefined;
        this.leaveDrawerEntry();
        if (changedByAction) {
          this.listState.reload(this.mode);
        }
      });
  }

  private closeDrawer(): void {
    this.drawerRef?.close();
  }

  /**
   * Takes the URL off the drawer once it closes from inside (Close button, Escape, backdrop).
   * When the list pushed the drawer's history entry, steps back to the list entry below it:
   * replacing the drawer entry instead would leave two identical list entries, and the
   * browser's Back button would seem to do nothing. A drawer opened from a link or bookmark
   * has no list entry below it, so its id is cleared in place.
   */
  private leaveDrawerEntry(): void {
    // Closed by the browser's Back button: the URL has already left the drawer.
    if (!this.route.snapshot.queryParamMap.get('id')) return;

    if ((this.location.getState() as DrawerHistoryState | null)?.openedFromList) {
      this.location.back();
    } else {
      this.clearDrawerQueryParam();
    }
  }

  private clearDrawerQueryParam(): void {
    if (!this.route.snapshot.queryParamMap.get('id')) return;

    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { id: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /**
   * Keeps the table header in sight while the page scrolls past the table.
   * Not matHeaderRowDef's sticky: true — the card scrolls horizontally, which
   * makes it the header's scroll container, so a CSS sticky header would never
   * stick to the page. Listens in the capture phase to catch the scroll of
   * whichever element scrolls the page (window or a shell container), and runs
   * outside the zone so scrolling never triggers change detection.
   */
  private pinTableHeaderOnScroll(): void {
    let frame = 0;
    const schedule = () => {
      if (!frame) {
        frame = requestAnimationFrame(() => {
          frame = 0;
          this.pinTableHeader();
        });
      }
    };

    // The page also changes height without scrolling (more pages, filtering), which
    // can leave the header below a now shorter table.
    const resizeObserver = new ResizeObserver(schedule);

    this.zone.runOutsideAngular(() => {
      document.addEventListener('scroll', schedule, { capture: true, passive: true });
      window.addEventListener('resize', schedule, { passive: true });
      resizeObserver.observe(this.host.nativeElement);
    });
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('scroll', schedule, { capture: true });
      window.removeEventListener('resize', schedule);
      resizeObserver.disconnect();
      cancelAnimationFrame(frame);
    });
  }

  /** Moves the header down to the top of the page's scroll area, never past the table's last row. */
  private pinTableHeader(): void {
    const table = this.host.nativeElement.querySelector<HTMLElement>('.table-container table');
    const header = table?.querySelector<HTMLElement>('thead');
    if (!table || !header) return;

    const tableTop = table.getBoundingClientRect().top;
    const maxOffset = table.offsetHeight - header.offsetHeight;
    const offset = Math.min(Math.max(this.scrollAreaTop(table) - tableTop, 0), maxOffset);
    header.style.transform = offset > 0 ? `translateY(${offset}px)` : '';
  }

  /** Viewport top of the nearest ancestor that scrolls vertically (0 when it's the window). */
  private scrollAreaTop(table: HTMLElement): number {
    // Starts above the card: its own overflow-x makes it a (horizontal-only) scroll container.
    const card = table.closest('.table-container');
    for (let el = card?.parentElement; el && el !== document.body; el = el.parentElement) {
      if (/auto|scroll|overlay/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight) {
        return Math.max(el.getBoundingClientRect().top, 0);
      }
    }
    return 0;
  }
}
