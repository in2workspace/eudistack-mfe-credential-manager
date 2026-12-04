import { computed } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NavigationEnd, Router } from '@angular/router';
import { firstValueFrom, of, Subject, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { MeService } from './me.service';
import { TenantService } from './tenant.service';
import { ThemeService } from './theme.service';
import { EventTypes, OidcSecurityService, PublicEventsService, ValidationResult } from 'angular-auth-oidc-client';
import { UserDataAuthenticationResponse } from '../models/dto/user-data-authentication-response.dto';
import { RoleType } from '../models/enums/auth-rol-type.enum';
import { TranslateService } from '@ngx-translate/core';
import { DialogWrapperService } from 'src/app/shared/components/dialog/dialog-wrapper/dialog-wrapper.service';
import { IAM_POST_LOGIN_ROUTE } from '../constants/iam.constants';

const mockUserDataWithClaims: UserDataAuthenticationResponse = {
  id: 'id',
  sub: 'subValue',
  commonName: 'commonNameValue',
  country: 'countryValue',
  serialNumber: 'serialNumberValue',
  email_verified: true,
  preferred_username: 'preferred_usernameValue',
  given_name: 'givenNameValue',
  credential_type: 'learcredential.employee.w3c.1',
  mandatee: {
    firstName: 'John',
    lastName: 'Doe',
    email: 'jhonDoe@example.com',
  },
  mandator: {
    id: 'mandator-id',
    organizationIdentifier: 'ORG123',
    organization: 'Test Organization',
    commonName: 'Mandator Name',
    email: 'mandator@example.com',
    serialNumber: '123456',
    country: 'Testland'
  },
  power: [
    {
      function: 'Onboarding',
      action: 'Execute',
      domain: 'localhost',
      type: 'type'
    }
  ],
  'tenant-id': 'tenant-idValue',
  emailAddress: 'someone@example.com',
  organizationIdentifier: 'ORG123',
  organization: 'Test Organization',
  name: 'John Doe',
  family_name: 'Doe',
};

const mockUserDataWithCert: UserDataAuthenticationResponse = {
  id: 'id',
  sub: 'subCert',
  commonName: 'Cert Common Name',
  country: 'CertLand',
  serial_number: '99999999',
  serialNumber: '99999999',
  email_verified: true,
  preferred_username: 'certUser',
  given_name: 'CertGivenName',
  'tenant-id': 'tenant-123',
  email: 'cert-user@example.com',
  emailAddress: 'cert-user@example.com',
  organizationIdentifier: 'ORG-CERT',
  organization: 'Cert Organization',
  name: 'John Cert',
  family_name: 'Cert',
};

const mockUserDataNoVCNoCert: UserDataAuthenticationResponse = {
  id: 'id',
  sub: 'subCert',
  commonName: 'Cert Common Name',
  country: 'CertLand',
  serialNumber: '99999999',
  email_verified: true,
  preferred_username: 'certUser',
  given_name: 'CertGivenName',
  'tenant-id': 'tenant-123',
  emailAddress: 'cert-user@example.com',
  organizationIdentifier: 'ORG-CERT',
  organization: 'Cert Organization',
  name: 'John Cert',
  family_name: 'Cert',
};

describe('AuthService', () => {
  let service: AuthService;
  let mockPublicEventsService: jest.Mocked<any>;
  let tenantServiceMock: { tenant: jest.Mock };
  let themeTenantDomain: string | null;
  let routerMock: { navigate: jest.Mock, url: string, navigated: boolean, events: Subject<unknown> };
  let meServiceMock: { fetchMe: jest.Mock };

  let oidcSecurityServiceMock: {
    checkAuth: jest.Mock,
    logoff: jest.Mock,
    authorize: jest.Mock,
    logoffAndRevokeTokens: jest.Mock,
    logoffLocal: jest.Mock,
  };

  beforeEach(() => {
    sessionStorage.clear();

    oidcSecurityServiceMock = {
      checkAuth: jest.fn().mockReturnValue(of({
        isAuthenticated: false,
        userData: null,
        accessToken: null
      })),
      authorize: jest.fn(),
      logoffAndRevokeTokens: jest.fn(),
      logoff: jest.fn().mockReturnValue(of()),
      logoffLocal: jest.fn(),
    };
    mockPublicEventsService = {
      registerForEvents: jest.fn().mockReturnValue(of())
    };

    const translateServiceMock = {
      instant: jest.fn((key: string) => key),
      get: jest.fn((keys: string[]) => of(Object.fromEntries(keys.map((key) => [key, key])))),
    };
    const dialogWrapperServiceMock = {
      openErrorInfoDialog: jest.fn().mockReturnValue({ afterClosed: () => of(undefined) }),
    };
    meServiceMock = {
      fetchMe: jest.fn().mockReturnValue(of({
        organizationIdentifier: 'ORG-TEST',
        role: 'LEAR',
        readOnly: false,
        tenant: 'sandbox'
      }))
    };
    tenantServiceMock = { tenant: jest.fn().mockReturnValue('localhost') };
    themeTenantDomain = null;
    // Mirrors ThemeService.tenantDomain: the theme value, else the tenant id upper-cased.
    const themeServiceMock = {
      get tenantDomain(): string {
        return themeTenantDomain ?? tenantServiceMock.tenant().toUpperCase();
      },
    };
    routerMock = { navigate: jest.fn().mockResolvedValue(true), url: '/', navigated: true, events: new Subject() };

    TestBed.configureTestingModule({
      providers: [
        AuthService,
        { provide: OidcSecurityService, useValue: oidcSecurityServiceMock },
        { provide: PublicEventsService, useValue: mockPublicEventsService },
        { provide: TranslateService, useValue: translateServiceMock },
        { provide: DialogWrapperService, useValue: dialogWrapperServiceMock },
        { provide: MeService, useValue: meServiceMock },
        { provide: TenantService, useValue: tenantServiceMock },
        { provide: ThemeService, useValue: themeServiceMock },
        { provide: Router, useValue: routerMock },
      ]
    });

    service = TestBed.inject(AuthService);

    jest.clearAllMocks();
  });

  afterEach(() => {
    TestBed.resetTestingModule();
    jest.clearAllMocks();
  });

  // --------------------------------------------------------------------------
  // creation / login / basic logout
  // --------------------------------------------------------------------------
  it('hauria de crear-se', () => {
    expect(service).toBeTruthy();
  });

  it('login(): truca authorize a OidcSecurityService', () => {
    service.login();
    expect(oidcSecurityServiceMock.authorize).toHaveBeenCalled();
  });

  it('logout(): truca logoff (RP-Initiated Logout)', () => {
    service.logout();
    expect(oidcSecurityServiceMock.logoff).toHaveBeenCalled();
  });

  // --------------------------------------------------------------------------
  // initial observables
  // --------------------------------------------------------------------------
  it('isLoggedIn() inicialment false', (done) => {
    service.isLoggedIn().subscribe(v => {
      expect(v).toBe(false);
      done();
    });
  });

  it('getUserData() inicialment null', (done) => {
    service.getUserData().subscribe(v => {
      expect(v).toBeNull();
      done();
    });
  });

  it('getMandateeEmail() inicialment ""', () => {
    expect(service.getMandateeEmail()).toBe('');
  });

  it('getToken() inicialment ""', (done) => {
    service.getToken().subscribe(v => {
      expect(v).toBe('');
      done();
    });
  });

  it('getName() inicialment ""', (done) => {
    service.getName().subscribe(v => {
      expect(v).toBe('');
      done();
    });
  });

  // --------------------------------------------------------------------------
  // hasPower()
  // --------------------------------------------------------------------------
  it('true si te "Onboarding" i accio "Execute"', () => {
    (service as any).userPowers.set([
      { function: 'Onboarding', action: ['Read', 'Execute', 'Write'] }
    ]);
    expect(service.hasPower('Onboarding', 'Execute')).toBe(true);
  });

  it('false si no te "Execute"', () => {
    (service as any).userPowers.set([
      { function: 'Onboarding', action: ['Read', 'Write'] }
    ]);
    expect(service.hasPower('Onboarding', 'Execute')).toBe(false);
  });

  it('false si no te "Onboarding"', () => {
    (service as any).userPowers.set([
      { function: 'OtherFunction', action: 'Execute' }
    ]);
    expect(service.hasPower('Onboarding', 'Execute')).toBe(false);
  });

  it('false si userPowers es buit', () => {
    (service as any).userPowers.set([]);
    expect(service.hasPower('Onboarding', 'Execute')).toBe(false);
  });

  // --------------------------------------------------------------------------
  // isSysAdmin()
  // --------------------------------------------------------------------------
  describe('isSysAdmin', () => {
    it('true amb power organization/EUDISTACK/System/Administration (action string)', () => {
      (service as any).userPowers.set([
        { type: 'organization', domain: 'EUDISTACK', function: 'System', action: 'Administration' }
      ]);
      expect(service.isSysAdmin()).toBe(true);
    });

    it('true amb Administration dins array d\'actions', () => {
      (service as any).userPowers.set([
        { type: 'organization', domain: 'EUDISTACK', function: 'System', action: ['Read', 'Administration'] }
      ]);
      expect(service.isSysAdmin()).toBe(true);
    });

    it('false si el domain no es EUDISTACK', () => {
      (service as any).userPowers.set([
        { type: 'organization', domain: 'OTHER', function: 'System', action: 'Administration' }
      ]);
      expect(service.isSysAdmin()).toBe(false);
    });

    it('false si userPowers es buit', () => {
      (service as any).userPowers.set([]);
      expect(service.isSysAdmin()).toBe(false);
    });
  });

  // --------------------------------------------------------------------------
  // canAccessAudit() (EUD-293)
  // Gates the "Audit" menu entry and `auditAccessGuard`. `hasPower` cannot be used: it ignores
  // the power type, and `Audit · Read` of type `organization` or `domain` is what counts.
  // --------------------------------------------------------------------------
  describe('canAccessAudit', () => {
    const auditPower = (type: string, domain: string, action: string | string[] = 'Read', fn = 'Audit') =>
      ({ type, domain, function: fn, action });

    beforeEach(() => {
      tenantServiceMock.tenant.mockReturnValue('sandbox');
      (service as any).userPowers.set([]);
    });

    it('true with organization · <tenant> · Audit · Read', () => {
      (service as any).userPowers.set([auditPower('organization', 'sandbox')]);
      expect(service.canAccessAudit()).toBe(true);
    });

    it('true with domain · <tenant> · Audit · Read', () => {
      (service as any).userPowers.set([auditPower('domain', 'sandbox')]);
      expect(service.canAccessAudit()).toBe(true);
    });

    it('does not tell upper from lower case in the domain', () => {
      (service as any).userPowers.set([auditPower('organization', 'SANDBOX')]);
      expect(service.canAccessAudit()).toBe(true);
    });

    it('true when Read is one of several actions', () => {
      (service as any).userPowers.set([auditPower('organization', 'sandbox', ['Write', 'Read'])]);
      expect(service.canAccessAudit()).toBe(true);
    });

    it('true for the system administrator, who needs no Audit · Read', () => {
      (service as any).userPowers.set([auditPower('organization', 'EUDISTACK', 'Administration', 'System')]);
      expect(service.canAccessAudit()).toBe(true);
    });

    it('true with an Audit · Read power of the theme tenantDomain, not of the tenant id', () => {
      tenantServiceMock.tenant.mockReturnValue('dome-dev2');
      themeTenantDomain = 'DOME';
      (service as any).userPowers.set([auditPower('organization', 'DOME')]);
      expect(service.canAccessAudit()).toBe(true);
    });

    it('false with an Audit · Read power of the tenant id when the theme declares another tenantDomain', () => {
      tenantServiceMock.tenant.mockReturnValue('dome-dev2');
      themeTenantDomain = 'DOME';
      (service as any).userPowers.set([auditPower('organization', 'dome-dev2')]);
      expect(service.canAccessAudit()).toBe(false);
    });

    it('false with Audit · Read of another tenant', () => {
      (service as any).userPowers.set([auditPower('organization', 'cgcom')]);
      expect(service.canAccessAudit()).toBe(false);
    });

    it('false with a power type that is neither organization nor domain', () => {
      (service as any).userPowers.set([auditPower('system', 'sandbox')]);
      expect(service.canAccessAudit()).toBe(false);
    });

    it('false with Audit · Write only', () => {
      (service as any).userPowers.set([auditPower('organization', 'sandbox', 'Write')]);
      expect(service.canAccessAudit()).toBe(false);
    });

    it('false with Read of another function', () => {
      (service as any).userPowers.set([auditPower('organization', 'sandbox', 'Read', 'Onboarding')]);
      expect(service.canAccessAudit()).toBe(false);
    });

    it('false without powers', () => {
      expect(service.canAccessAudit()).toBe(false);
    });

    it('false while the tenant is unresolved, even for a power with an empty domain', () => {
      tenantServiceMock.tenant.mockReturnValue('');
      (service as any).userPowers.set([auditPower('organization', '')]);
      expect(service.canAccessAudit()).toBe(false);
    });

    it('follows the powers once the ID token fills them, so a computed() menu entry updates', () => {
      const entry = computed(() => service.canAccessAudit());
      expect(entry()).toBe(false);

      (service as any).userPowers.set([auditPower('organization', 'sandbox')]);

      expect(entry()).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // canAccessSettings()
  // The one predicate shared by settingsGuard, the navbar entry and the Settings
  // sidenav (EUD-72 §2.3/§7.2). Menu and guard must not be able to disagree.
  // --------------------------------------------------------------------------
  describe('canAccessSettings', () => {
    const SYSADMIN_POWER = {
      type: 'organization', domain: 'EUDISTACK', function: 'System', action: 'Administration'
    };

    beforeEach(() => {
      (service as any).userPowers.set([]);
    });

    it('false mentre el rol no esta resolt: la porta queda tancada fins que respon /me', () => {
      service.resolvedRole.set(null);
      expect(service.canAccessSettings()).toBe(false);
    });

    it('false per LEAR', () => {
      service.resolvedRole.set(RoleType.LEAR);
      expect(service.canAccessSettings()).toBe(false);
    });

    it('true per TENANT_ADMIN', () => {
      service.resolvedRole.set(RoleType.TENANT_ADMIN);
      expect(service.canAccessSettings()).toBe(true);
    });

    it('true per SYSADMIN_READONLY (el catalog es renderitza en read-only)', () => {
      service.resolvedRole.set(RoleType.SYSADMIN_READONLY);
      expect(service.canAccessSettings()).toBe(true);
    });

    // L'escapatoria del SysAdmin de plataforma: si /me falla, refreshRoleFromBackend()
    // resol a LEAR i el rol del backend ja no el pot identificar — nomes el token.
    it('true per un SysAdmin nomes conegut pel token quan /me ha fallat', () => {
      service.resolvedRole.set(RoleType.LEAR);
      (service as any).userPowers.set([SYSADMIN_POWER]);
      expect(service.canAccessSettings()).toBe(true);
    });

    it('reacciona al canvi de resolvedRole dins d\'un computed', () => {
      service.resolvedRole.set(RoleType.LEAR);
      const canSee = TestBed.runInInjectionContext(() =>
        computed(() => service.canAccessSettings())
      );
      expect(canSee()).toBe(false);

      service.resolvedRole.set(RoleType.TENANT_ADMIN);
      expect(canSee()).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // hasAdminOrganizationIdentifier()
  // Now derived from `roleType` signal (populated by GET /api/v1/me).
  // --------------------------------------------------------------------------
  describe('hasAdminOrganizationIdentifier', () => {
    it('true cuando el role es TENANT_ADMIN', () => {
      service.resolvedRole.set(RoleType.TENANT_ADMIN);
      expect(service.hasAdminOrganizationIdentifier()).toBe(true);
    });

    it('true cuando el role es SYSADMIN_READONLY', () => {
      service.resolvedRole.set(RoleType.SYSADMIN_READONLY);
      expect(service.hasAdminOrganizationIdentifier()).toBe(true);
    });

    it('false cuando el role es LEAR', () => {
      service.resolvedRole.set(RoleType.LEAR);
      expect(service.hasAdminOrganizationIdentifier()).toBe(false);
    });
  });

  // --------------------------------------------------------------------------
  // resolvedRole / roleType / resolveRole$()
  // --------------------------------------------------------------------------
  describe('resolveRole$', () => {
    it('roleType() reporta LEAR mentre el rol no esta resolt', () => {
      expect(service.resolvedRole()).toBeNull();
      expect(service.roleType()).toBe(RoleType.LEAR);
    });

    it('dispara fetchMe i emet el rol resolt pel backend', async () => {
      meServiceMock.fetchMe.mockReturnValue(of({
        organizationIdentifier: 'ORG-TEST',
        role: 'TENANT_ADMIN',
        readOnly: false,
        tenantType: 'simple'
      }));

      const role = await firstValueFrom(service.resolveRole$());

      expect(meServiceMock.fetchMe).toHaveBeenCalledTimes(1);
      expect(role).toBe(RoleType.TENANT_ADMIN);
      expect(service.roleType()).toBe(RoleType.TENANT_ADMIN);
    });

    it('no torna a cridar fetchMe si el rol ja esta resolt', async () => {
      service.resolvedRole.set(RoleType.SYSADMIN_READONLY);

      const role = await firstValueFrom(service.resolveRole$());

      expect(role).toBe(RoleType.SYSADMIN_READONLY);
      expect(meServiceMock.fetchMe).not.toHaveBeenCalled();
    });

    it('dedupeix crides concurrents en un sol GET /me', async () => {
      const me$ = new Subject<any>();
      meServiceMock.fetchMe.mockReturnValue(me$);

      const first = firstValueFrom(service.resolveRole$());
      const second = firstValueFrom(service.resolveRole$());

      expect(meServiceMock.fetchMe).toHaveBeenCalledTimes(1);

      me$.next({
        organizationIdentifier: 'ORG-TEST',
        role: 'TENANT_ADMIN',
        readOnly: false,
        tenantType: 'simple'
      });
      me$.complete();

      expect(await first).toBe(RoleType.TENANT_ADMIN);
      expect(await second).toBe(RoleType.TENANT_ADMIN);
    });

    it('resol a LEAR si fetchMe falla, en lloc de quedar penjat', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      meServiceMock.fetchMe.mockReturnValue(throwError(() => new Error('boom')));

      expect(await firstValueFrom(service.resolveRole$())).toBe(RoleType.LEAR);
      expect(service.resolvedRole()).toBe(RoleType.LEAR);
    });

  });

  // --------------------------------------------------------------------------
  // getMandator()
  // --------------------------------------------------------------------------
  it('getMandator() retorna l\'observable amb el mandator', (done) => {
    const mockMandator = {
      id: 'mandator-id',
      organizationIdentifier: 'ORG123',
      organization: 'Test Org',
      commonName: 'Some Name',
      email: 'some@example.com',
      serialNumber: '123',
      country: 'SomeCountry'
    };
    (service as any).mandatorSubject.next(mockMandator);

    service.getMandator().subscribe(m => {
      expect(m).toEqual(mockMandator);
      done();
    });
  });

  // --------------------------------------------------------------------------
  // handleLoginCallback()
  // --------------------------------------------------------------------------
  it('setejaria userData i token si autenticat i amb claims valids', (done) => {
    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: mockUserDataWithClaims,
      accessToken: 'test-token'
    }));

    service.handleLoginCallback();

    service.isLoggedIn().subscribe(isLogged => {
      expect(isLogged).toBe(true);
      service.getUserData().subscribe(ud => {
        expect(ud).toEqual(mockUserDataWithClaims);
        service.getToken().subscribe(token => {
          expect(token).toBe('test-token');
          done();
        });
      });
    });
  });

  it('omple el correu del mandatee despres de handleUserAuthentication()', () => {
    (service as any).handleUserAuthentication(mockUserDataWithClaims);

    expect(service.getMandateeEmail()).toBe('jhonDoe@example.com');
  });

  it('fa logout si autenticat pero sense power Onboarding Execute', async () => {
    const userDataWithoutOnboarding: UserDataAuthenticationResponse = {
      ...mockUserDataWithClaims,
      power: [{ function: 'OtherFunction', action: 'Write', domain: 'domain', type: 'type' }]
    };

    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: userDataWithoutOnboarding,
      accessToken: 'abc'
    }));
    const logoutSpy = jest.spyOn(service, 'logout');

    service.handleLoginCallback();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(logoutSpy).toHaveBeenCalled();
  });

  it('fa logout si el power Onboarding/Execute no correspon al tenant actual (cross-tenant bypass)', async () => {
    const crossTenantUserData: UserDataAuthenticationResponse = {
      ...mockUserDataWithClaims,
      power: [{ function: 'Onboarding', action: 'Execute', domain: 'kpmg', type: 'domain' }]
    };

    tenantServiceMock.tenant.mockReturnValue('dome');
    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: crossTenantUserData,
      accessToken: 'cross-tenant-token'
    }));
    const logoutSpy = jest.spyOn(service, 'logout');

    service.handleLoginCallback();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(logoutSpy).toHaveBeenCalled();
  });

  it('accepts a DOME power on tenant dome-dev2 when the theme declares tenantDomain DOME', async () => {
    tenantServiceMock.tenant.mockReturnValue('dome-dev2');
    themeTenantDomain = 'DOME';
    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: { ...mockUserDataWithClaims, power: [{ function: 'Onboarding', action: 'Execute', domain: 'DOME', type: 'domain' }] },
      accessToken: 'dome-token'
    }));
    const logoutSpy = jest.spyOn(service, 'logout');

    service.handleLoginCallback();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(logoutSpy).not.toHaveBeenCalled();
  });

  it('logs out a DOME-DEV2-only power when the theme declares tenantDomain DOME', async () => {
    tenantServiceMock.tenant.mockReturnValue('dome-dev2');
    themeTenantDomain = 'DOME';
    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: { ...mockUserDataWithClaims, power: [{ function: 'Onboarding', action: 'Execute', domain: 'DOME-DEV2', type: 'domain' }] },
      accessToken: 'dome-dev2-token'
    }));
    const logoutSpy = jest.spyOn(service, 'logout');

    service.handleLoginCallback();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(logoutSpy).toHaveBeenCalled();
  });

  it('without tenantDomain in the theme, accepts the upper-cased tenant id as power domain', async () => {
    tenantServiceMock.tenant.mockReturnValue('dome-dev2');
    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: { ...mockUserDataWithClaims, power: [{ function: 'Onboarding', action: 'Execute', domain: 'DOME-DEV2', type: 'domain' }] },
      accessToken: 'fallback-token'
    }));
    const logoutSpy = jest.spyOn(service, 'logout');

    service.handleLoginCallback();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(logoutSpy).not.toHaveBeenCalled();
  });

  it('accepta login d\'un SysAdmin sense power Onboarding/Execute', (done) => {
    const sysAdminUserData: UserDataAuthenticationResponse = {
      ...mockUserDataWithClaims,
      power: [{ type: 'organization', domain: 'EUDISTACK', function: 'System', action: 'Administration' }]
    };

    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: sysAdminUserData,
      accessToken: 'sysadmin-token'
    }));
    const logoutSpy = jest.spyOn(service, 'logout');

    service.handleLoginCallback();

    expect(logoutSpy).not.toHaveBeenCalled();
    service.isLoggedIn().subscribe(isLogged => {
      expect(isLogged).toBe(true);
      done();
    });
  });

  it('fa logout si autenticat pero sense mandatee/mandator (no powers)', async () => {
    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: true,
      userData: mockUserDataNoVCNoCert,
      accessToken: 'some-token'
    }));
    const logoutSpy = jest.spyOn(service, 'logout');

    service.handleLoginCallback();
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(logoutSpy).toHaveBeenCalled();
  });

  it('no canvia estats si no autenticat', (done) => {
    oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
      isAuthenticated: false,
      userData: null,
      accessToken: ''
    }));

    service.handleLoginCallback();

    service.isLoggedIn().subscribe(isLoggedIn => {
      expect(isLoggedIn).toBe(false);
      service.getUserData().subscribe(ud => {
        expect(ud).toBeNull();
        service.getToken().subscribe(token => {
          expect(token).toBe('');
          done();
        });
      });
    });
  });

  // --------------------------------------------------------------------------
  // handleUserAuthentication()
  // --------------------------------------------------------------------------
  it('gestiona el flux flat claims a handleUserAuthentication()', () => {
    const handleFlatClaimsLoginSpy = jest.spyOn(service as any, 'handleFlatClaimsLogin');

    (service as any).handleUserAuthentication(mockUserDataWithClaims);
    expect(handleFlatClaimsLoginSpy).toHaveBeenCalledWith(mockUserDataWithClaims);
    expect(service.roleType()).toBe(RoleType.LEAR);
  });

  it('extractDataFromCertificate extreu dades correctament', () => {
    const result = (service as any).extractDataFromCertificate(mockUserDataWithCert);
    expect(result).toEqual({
      id: mockUserDataWithCert.id,
      organizationIdentifier: mockUserDataWithCert.organizationIdentifier,
      organization: mockUserDataWithCert.organization,
      commonName: mockUserDataWithCert.name,
      email: mockUserDataWithCert.email ?? '',
      serialNumber: mockUserDataWithCert.serial_number ?? '',
      country: mockUserDataWithCert.country
    });
  });

  it('handleUserAuthentication logs error si no hi ha mandatee ni mandator', () => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

    (service as any).handleUserAuthentication(mockUserDataNoVCNoCert);

    expect(consoleErrorSpy).toHaveBeenCalledWith('Missing mandatee or mandator claims in ID Token.');
  });

  // --------------------------------------------------------------------------
  // logout()
  // --------------------------------------------------------------------------
  describe('logout', () => {
    it('crida logoff (RP-Initiated Logout) sense netejar sessionStorage abans', () => {
      service.logout();
      expect(oidcSecurityServiceMock.logoff).toHaveBeenCalled();
    });

    it('si logoff() falla, navega a /home com a fallback', () => {
      oidcSecurityServiceMock.logoff.mockReturnValueOnce(throwError(() => new Error('network error')));
      service.logout();
      expect(routerMock.navigate).toHaveBeenCalledWith(['/home']);
    });
  });

  // --------------------------------------------------------------------------
  // checkAuth$()
  // --------------------------------------------------------------------------
  describe('checkAuth$', () => {
    it('marca autenticat i invoca handleUserAuthentication si valid', (done) => {
      const handleUserAuthSpy = jest.spyOn(service as any, 'handleUserAuthentication');
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: true,
        userData: mockUserDataWithClaims,
        accessToken: 'xxx'
      }));

      service.checkAuth$().subscribe(() => {
        expect(handleUserAuthSpy).toHaveBeenCalledWith(mockUserDataWithClaims);
        service.isLoggedIn().subscribe(isLoggedIn => {
          expect(isLoggedIn).toBe(true);
          done();
        });
      });
    });

    it('marca no autenticat si isAuthenticated=false', (done) => {
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false,
        userData: mockUserDataWithCert,
        accessToken: ''
      }));

      service.checkAuth$().subscribe(() => {
        service.isLoggedIn().subscribe(isLoggedIn => {
          expect(isLoggedIn).toBe(false);
          done();
        });
      });
    });

    it('propaga error si checkAuth llenca', (done) => {
      const error = new Error('Some error');
      const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      oidcSecurityServiceMock.checkAuth.mockReturnValue(throwError(() => error));

      service.checkAuth$().subscribe({
        next: () => {
          fail('S\'esperava un error');
        },
        error: err => {
          expect(err).toBe(error);
          expect(consoleErrorSpy).toHaveBeenCalledWith(
            'Checking authentication: error in initial authentication.'
          );
          done();
        }
      });
    });

  });

  // --------------------------------------------------------------------------
  // public routes vs silent-SSO
  // --------------------------------------------------------------------------
  describe('rutes públiques i silent-SSO', () => {
    let originalLocation: Location;

    const setPathname = (pathname: string) => {
      Object.defineProperty(globalThis, 'location', {
        value: { pathname },
        writable: true,
        configurable: true,
      });
    };

    beforeEach(() => {
      originalLocation = globalThis.location;
    });

    afterEach(() => {
      Object.defineProperty(globalThis, 'location', {
        value: originalLocation,
        writable: true,
        configurable: true,
      });
    });

    /** Signs in with the page on `pathname` and reports whether the user is sent on to the credential list. */
    const signInSendsToList = async (pathname: string): Promise<boolean> => {
      setPathname(pathname);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: true,
        userData: mockUserDataWithClaims,
        accessToken: 'xxx'
      }));
      await firstValueFrom(service.checkAuth$());
      return routerMock.navigate.mock.calls.some(([commands]) => commands[0] === IAM_POST_LOGIN_ROUTE);
    };

    it('isOnPublicRoute(): true per a /issuer/credential-offer', () => {
      setPathname('/issuer/credential-offer');
      expect((service as any).isOnPublicRoute()).toBe(true);
    });

    it('isOnPublicRoute(): true per a /issuer/credential-offer-refresh/:token', () => {
      setPathname('/issuer/credential-offer-refresh/87934cc5-6e26-47c7-9bfd-453d5c6f8148');
      expect((service as any).isOnPublicRoute()).toBe(true);
    });

    it('isOnPublicRoute(): true per a la variant sense baseHref /credential-offer', () => {
      setPathname('/credential-offer');
      expect((service as any).isOnPublicRoute()).toBe(true);
    });

    it('isOnPublicRoute(): false per a una ruta protegida', () => {
      setPathname('/issuer/organization/credentials');
      expect((service as any).isOnPublicRoute()).toBe(false);
    });

    it('isOnPublicRoute(): false quan "credential-offer" no està al principi del path (startsWith, no includes)', () => {
      setPathname('/issuer/organization/credential-offer-audit');
      expect((service as any).isOnPublicRoute()).toBe(false);
    });

    it.each(['/', '/home', '/home/'])('en iniciar sessió a %s porta al llistat', async (pathname) => {
      expect(await signInSendsToList(pathname)).toBe(true);
    });

    it.each(['/organization/credentials', '/homepage', '/issuer/home'])('en iniciar sessió a %s no porta al llistat', async (pathname) => {
      expect(await signInSendsToList(pathname)).toBe(false);
    });

    describe('amb el base href /issuer/ dels desplegaments', () => {
      let base: HTMLBaseElement;

      beforeEach(() => {
        base = document.createElement('base');
        base.href = '/issuer/';
        document.head.appendChild(base);
      });

      afterEach(() => base.remove());

      it.each(['/issuer', '/issuer/', '/issuer/home', '/issuer/home/'])('en iniciar sessió a %s porta al llistat', async (pathname) => {
        expect(await signInSendsToList(pathname)).toBe(true);
      });

      it.each(['/issuer/organization/credentials', '/issuerx/home', '/issuer/homepage'])('en iniciar sessió a %s no porta al llistat', async (pathname) => {
        expect(await signInSendsToList(pathname)).toBe(false);
      });
    });

    it('checkAuth$: en recarregar una ruta protegida no redirigeix al llistat encara que router.url sigui "/"', (done) => {
      setPathname('/issuer/organization/credentials');
      routerMock.url = '/';
      jest.spyOn(service as any, 'isAuthorizedForCurrentTenant').mockReturnValue(true);
      jest.spyOn(service as any, 'handleUserAuthentication').mockImplementation(() => undefined);
      jest.spyOn(service as any, 'refreshRoleFromBackend').mockImplementation(() => undefined);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({ isAuthenticated: true, userData: {} }));

      service.checkAuth$().subscribe(() => {
        expect(routerMock.navigate).not.toHaveBeenCalled();
        done();
      });
    });

    it('checkAuth$: NO dispara el silent-SSO en ruta pública quan no autenticat', (done) => {
      sessionStorage.clear();
      jest.spyOn(service as any, 'isOnPublicRoute').mockReturnValue(true);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false,
        userData: null,
        accessToken: ''
      }));

      service.checkAuth$().subscribe(() => {
        expect(oidcSecurityServiceMock.authorize).not.toHaveBeenCalled();
        done();
      });
    });

    it('checkAuth$: dispara el silent-SSO en ruta protegida quan no autenticat', (done) => {
      sessionStorage.clear();
      jest.spyOn(service as any, 'isOnPublicRoute').mockReturnValue(false);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false,
        userData: null,
        accessToken: ''
      }));

      service.checkAuth$().subscribe(() => {
        expect(oidcSecurityServiceMock.authorize).toHaveBeenCalledWith(
          undefined,
          { customParams: { prompt: 'none' } }
        );
        done();
      });
    });

    it('checkAuth$: NO emet authCheckComplete$=true si dispara el silent-SSO (redirecció pendent)', (done) => {
      sessionStorage.clear();
      jest.spyOn(service as any, 'isOnPublicRoute').mockReturnValue(false);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false,
        userData: null,
        accessToken: ''
      }));

      service.checkAuth$().subscribe(() => {
        // La redirecció (authorize) és asíncrona: mentre la pàgina no ha
        // navegat encara, els guards no han de veure authCheckComplete$=true
        // amb userPowers buit — això causava un fals "Access Denied" + logout
        // competint amb la redirecció SSO pendent.
        expect((service as any).authCheckCompleteSubject.getValue()).toBe(false);
        done();
      });
    });

    it('checkAuth$: SÍ emet authCheckComplete$=true quan el silent-SSO ja s\'havia intentat (no-op)', async () => {
      sessionStorage.clear();
      sessionStorage.setItem((AuthService as any).SSO_SILENT_ATTEMPT_KEY, 'true');
      jest.spyOn(service as any, 'isOnPublicRoute').mockReturnValue(false);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false,
        userData: null,
        accessToken: ''
      }));

      await firstValueFrom(service.checkAuth$());
      // finalize() runs its callback after the value reaches the subscriber, so
      // read the subject synchronously once the stream has settled (same pattern
      // as the pending-redirect case above, which asserts it stays false).
      expect(oidcSecurityServiceMock.authorize).not.toHaveBeenCalled();
      expect((service as any).authCheckCompleteSubject.getValue()).toBe(true);
    });
  });

  // --------------------------------------------------------------------------
  // consumeSessionExpiredRedirect() — landing from the Verifier's OIDC logout
  // failure redirect (<loginPageUri>?error=session_expired)
  // --------------------------------------------------------------------------
  describe('consumeSessionExpiredRedirect (via checkAuth$)', () => {
    let originalLocation: Location;
    let replaceStateSpy: jest.SpyInstance;
    let dialogMock: { openErrorInfoDialog: jest.Mock };

    const setLocation = (pathname: string, search: string) => {
      Object.defineProperty(globalThis, 'location', {
        value: { pathname, search },
        writable: true,
        configurable: true,
      });
    };

    beforeEach(() => {
      originalLocation = globalThis.location;
      replaceStateSpy = jest.spyOn(globalThis.history, 'replaceState').mockImplementation(() => undefined);
      dialogMock = TestBed.inject(DialogWrapperService) as unknown as { openErrorInfoDialog: jest.Mock };
    });

    afterEach(() => {
      Object.defineProperty(globalThis, 'location', {
        value: originalLocation,
        writable: true,
        configurable: true,
      });
      replaceStateSpy.mockRestore();
    });

    it('with ?error=session_expired: clears sessionStorage', (done) => {
      // Arrange
      setLocation('/home', '?error=session_expired');
      sessionStorage.setItem('some-leftover-key', 'stale');
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert
        expect(sessionStorage.getItem('some-leftover-key')).toBeNull();
        done();
      });
    });

    it('with ?error=session_expired: opens the session-expired info dialog', (done) => {
      // Arrange
      setLocation('/home', '?error=session_expired');
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert
        expect(dialogMock.openErrorInfoDialog).toHaveBeenCalledWith(
          expect.anything(),
          'error.sessionExpired.message',
          'error.sessionExpired.title'
        );
        done();
      });
    });

    it('with ?error=session_expired: does NOT trigger the silent-SSO retry', (done) => {
      // Arrange
      setLocation('/home', '?error=session_expired');
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert
        expect(oidcSecurityServiceMock.authorize).not.toHaveBeenCalled();
        done();
      });
    });

    it('with ?error=session_expired: strips the error param but keeps the rest of the query string', (done) => {
      // Arrange
      setLocation('/home', '?error=session_expired&foo=bar');
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert
        expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/home?foo=bar');
        done();
      });
    });

    it('with ?error=session_expired and the Router has not completed its initial navigation: defers stripping the param until NavigationEnd fires', (done) => {
      // Arrange
      setLocation('/home', '?error=session_expired');
      routerMock.navigated = false;
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert: not stripped yet, the Router hasn't settled its initial navigation
        expect(replaceStateSpy).not.toHaveBeenCalled();

        routerMock.events.next(new NavigationEnd(1, '/home', '/home'));

        expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/home');
        done();
      });
    });

    it('with ?error=session_expired and the Router has not completed its initial navigation: ignores non-NavigationEnd router events', (done) => {
      // Arrange
      setLocation('/home', '?error=session_expired');
      routerMock.navigated = false;
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        routerMock.events.next({ id: 1 });

        // Assert
        expect(replaceStateSpy).not.toHaveBeenCalled();
        done();
      });
    });

    it('with ?error=session_expired: waits for the i18n loader before opening the dialog, with translated text rather than raw keys', (done) => {
      // Arrange
      setLocation('/home', '?error=session_expired');
      const translations$ = new Subject<Record<string, string>>();
      const translateServiceMock = TestBed.inject(TranslateService) as unknown as { get: jest.Mock };
      translateServiceMock.get.mockReturnValue(translations$);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert: still waiting on the i18n HTTP load
        expect(dialogMock.openErrorInfoDialog).not.toHaveBeenCalled();

        translations$.next({
          'error.sessionExpired.title': 'Sesión Caducada',
          'error.sessionExpired.message': 'Tu sesión ha caducado. Por favor, inicia sesión de nuevo.',
        });

        expect(dialogMock.openErrorInfoDialog).toHaveBeenCalledWith(
          expect.anything(),
          'Tu sesión ha caducado. Por favor, inicia sesión de nuevo.',
          'Sesión Caducada'
        );
        done();
      });
    });

    it('without ?error=session_expired: does not clear sessionStorage nor open the dialog', (done) => {
      // Arrange
      setLocation('/home', '');
      sessionStorage.setItem('some-key', 'value');
      jest.spyOn(service as any, 'isOnPublicRoute').mockReturnValue(true);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert
        expect(sessionStorage.getItem('some-key')).toBe('value');
        expect(dialogMock.openErrorInfoDialog).not.toHaveBeenCalled();
        expect(replaceStateSpy).not.toHaveBeenCalled();
        done();
      });
    });

    it('with an unrelated ?error= value: falls through to the normal not-authenticated handling', (done) => {
      // Arrange
      // AuthService's constructor already ran checkAuth$() once on injection (real
      // location, no ?error=), which flips SSO_SILENT_ATTEMPT_KEY on — clear it so
      // this test's own trySilentSsoOnce() is not a no-op (same pattern as the
      // "rutes públiques i silent-SSO" tests above).
      sessionStorage.clear();
      setLocation('/issuer/organization/credentials', '?error=login_required');
      jest.spyOn(service as any, 'isOnPublicRoute').mockReturnValue(false);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false, userData: null, accessToken: ''
      }));

      // Act
      service.checkAuth$().subscribe(() => {
        // Assert
        expect(dialogMock.openErrorInfoDialog).not.toHaveBeenCalled();
        expect(oidcSecurityServiceMock.authorize).toHaveBeenCalledWith(
          undefined,
          { customParams: { prompt: 'none' } }
        );
        done();
      });
    });
  });

  // --------------------------------------------------------------------------
  // subscribeToAuthEvents
  // --------------------------------------------------------------------------
  describe('subscribeToAuthEvents', () => {
    let eventSubject: Subject<any>;
    let dialog: { openErrorInfoDialog: jest.Mock };

    beforeEach(() => {
      eventSubject = new Subject();
      jest.spyOn(service, 'checkAuth$').mockReturnValue(of({ isAuthenticated: false } as any));
      jest.spyOn(service, 'logout').mockImplementation(() => {});
      jest.spyOn(service, 'authorize').mockImplementation();
      mockPublicEventsService.registerForEvents.mockReturnValue(eventSubject.asObservable());
      dialog = TestBed.inject(DialogWrapperService) as unknown as { openErrorInfoDialog: jest.Mock };
    });

    it('gestiona SilentRenewStarted', () => {
      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.SilentRenewStarted });
      expect(service.authorize).not.toHaveBeenCalled();
    });

    it('gestiona SilentRenewFailed offline', () => {
      jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const consoleError = jest.spyOn(console, 'error').mockImplementation();
      const addEventListenerSpy = jest.spyOn(globalThis, 'addEventListener');

      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.SilentRenewFailed });

      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('offline mode'), expect.anything());
      expect(addEventListenerSpy).toHaveBeenCalledWith('online', expect.any(Function));

      consoleError.mockRestore();
    });

    it('online handler: not authenticated after reconnect -> logs error and calls authorize', () => {
      jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const consoleError = jest.spyOn(console, 'error').mockImplementation();
      const removeListenerSpy = jest.spyOn(globalThis, 'removeEventListener').mockImplementation();

      let capturedHandler: (() => void) | undefined;
      jest.spyOn(globalThis, 'addEventListener').mockImplementation((event: any, handler: any) => {
        if (event === 'online') capturedHandler = handler;
      });

      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.SilentRenewFailed });
      expect(capturedHandler).toBeDefined();

      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({ isAuthenticated: false, userData: null, accessToken: null }));
      capturedHandler!();

      expect(consoleError).toHaveBeenCalledWith('User still not authenticated after reconnect, logging out');
      expect(dialog.openErrorInfoDialog).toHaveBeenCalledWith(
        expect.anything(), 'error.auth.sessionExpired', 'error.auth.title'
      );
      expect(service.authorize).toHaveBeenCalled();
      expect(removeListenerSpy).toHaveBeenCalledWith('online', capturedHandler);

      consoleError.mockRestore();
      removeListenerSpy.mockRestore();
    });

    it('online handler: error during reauth -> logs error and calls authorize', () => {
      jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
      const consoleError = jest.spyOn(console, 'error').mockImplementation();
      const removeListenerSpy = jest.spyOn(globalThis, 'removeEventListener').mockImplementation();

      let capturedHandler: (() => void) | undefined;
      jest.spyOn(globalThis, 'addEventListener').mockImplementation((event: any, handler: any) => {
        if (event === 'online') capturedHandler = handler;
      });

      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.SilentRenewFailed });
      expect(capturedHandler).toBeDefined();

      const reconnectError = new Error('Network error');
      jest.spyOn(service, 'checkAuth$').mockReturnValue(throwError(() => reconnectError));
      capturedHandler!();

      expect(consoleError).toHaveBeenCalledWith('Error while reauthenticating after reconnect:', reconnectError);
      expect(dialog.openErrorInfoDialog).toHaveBeenCalledWith(
        expect.anything(), 'error.auth.sessionExpired', 'error.auth.title'
      );
      expect(service.authorize).toHaveBeenCalled();

      consoleError.mockRestore();
      removeListenerSpy.mockRestore();
    });

    it('gestiona SilentRenewFailed online -> authorize()', () => {
      jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      const consoleError = jest.spyOn(console, 'error').mockImplementation();

      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.SilentRenewFailed });

      expect(consoleError).toHaveBeenCalledWith('Silent token refresh failed: online mode, proceeding to logout', expect.anything());
      expect(dialog.openErrorInfoDialog).toHaveBeenCalledWith(
        expect.anything(), 'error.auth.sessionExpired', 'error.auth.title'
      );
      expect(service.authorize).toHaveBeenCalled();

      consoleError.mockRestore();
    });

    it('SilentRenewFailed online: no llama a authorize() hasta que el usuario cierra el diáleg', () => {
      jest.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      const consoleError = jest.spyOn(console, 'error').mockImplementation();
      const afterClosedSubject = new Subject<void>();
      dialog.openErrorInfoDialog.mockReturnValueOnce({ afterClosed: () => afterClosedSubject.asObservable() });

      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.SilentRenewFailed });

      expect(dialog.openErrorInfoDialog).toHaveBeenCalled();
      expect(service.authorize).not.toHaveBeenCalled();

      afterClosedSubject.next();
      afterClosedSubject.complete();

      expect(service.authorize).toHaveBeenCalled();

      consoleError.mockRestore();
    });

    it('gestiona IdTokenExpired', () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation();
      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.IdTokenExpired });
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('Session expired'), expect.anything());
      consoleError.mockRestore();
    });

    it('gestiona TokenExpired', () => {
      const consoleError = jest.spyOn(console, 'error').mockImplementation();
      service.subscribeToAuthEvents();
      eventSubject.next({ type: EventTypes.TokenExpired });
      expect(consoleError).toHaveBeenCalledWith(expect.stringContaining('Session expired'), expect.anything());
      consoleError.mockRestore();
    });
  });

  // --------------------------------------------------------------------------
  // feedback quan la llibreria rebutja el token (iat / MaxOffsetExpired, EUD bug)
  // --------------------------------------------------------------------------
  describe('token rebutjat per la llibreria (NewAuthenticationResult)', () => {
    let eventSubject: Subject<any>;
    let dialog: { openErrorInfoDialog: jest.Mock };

    const flush = () => new Promise<void>(resolve => setTimeout(resolve, 0));

    const emitResult = (validationResult: ValidationResult, isRenewProcess = false) =>
      eventSubject.next({
        type: EventTypes.NewAuthenticationResult,
        value: { isAuthenticated: false, validationResult, isRenewProcess },
      });

    beforeEach(() => {
      sessionStorage.clear();
      eventSubject = new Subject();
      mockPublicEventsService.registerForEvents.mockReturnValue(eventSubject.asObservable());
      dialog = TestBed.inject(DialogWrapperService) as unknown as { openErrorInfoDialog: jest.Mock };

      // Re-wire the event subscription onto the live stream (constructor ran with of()).
      service.subscribeToAuthEvents();

      jest.spyOn(service as any, 'isOnPublicRoute').mockReturnValue(false);
      oidcSecurityServiceMock.checkAuth.mockReturnValue(of({
        isAuthenticated: false,
        userData: null,
        accessToken: '',
      }));
    });

    it('MaxOffsetExpired: navega a /home, obre el diàleg específic de rellotge i NO fa silent-SSO', async () => {
      emitResult(ValidationResult.MaxOffsetExpired);

      await firstValueFrom(service.checkAuth$());
      await flush();

      expect(oidcSecurityServiceMock.authorize).not.toHaveBeenCalled();
      expect(routerMock.navigate).toHaveBeenCalledWith(['/home']);
      expect(dialog.openErrorInfoDialog).toHaveBeenCalledWith(
        expect.anything(), 'error.auth.clockSkew', 'error.auth.title'
      );
    });

    it('altres ValidationResult de rebuig: missatge genèric error.auth.tokenRejected', async () => {
      emitResult(ValidationResult.SignatureFailed);

      await firstValueFrom(service.checkAuth$());
      await flush();

      expect(routerMock.navigate).toHaveBeenCalledWith(['/home']);
      expect(dialog.openErrorInfoDialog).toHaveBeenCalledWith(
        expect.anything(), 'error.auth.tokenRejected', 'error.auth.title'
      );
      expect(oidcSecurityServiceMock.authorize).not.toHaveBeenCalled();
    });

    it('LoginRequired (resposta esperada del prompt=none) NO suprimeix el silent-SSO ni obre diàleg', async () => {
      emitResult(ValidationResult.LoginRequired);

      await firstValueFrom(service.checkAuth$());
      await flush();

      expect(oidcSecurityServiceMock.authorize).toHaveBeenCalledWith(
        undefined, { customParams: { prompt: 'none' } }
      );
      expect(dialog.openErrorInfoDialog).not.toHaveBeenCalled();
      expect(routerMock.navigate).not.toHaveBeenCalledWith(['/home']);
    });

    it('isRenewProcess=true s\'ignora (ho gestiona SilentRenewFailed)', async () => {
      emitResult(ValidationResult.MaxOffsetExpired, true);

      await firstValueFrom(service.checkAuth$());
      await flush();

      expect(dialog.openErrorInfoDialog).not.toHaveBeenCalled();
      expect(routerMock.navigate).not.toHaveBeenCalledWith(['/home']);
      expect(oidcSecurityServiceMock.authorize).toHaveBeenCalled(); // el silent-SSO segueix el seu curs
    });

    it('en ruta pública: ni diàleg ni silent-SSO tot i el rebuig', async () => {
      (service as any).isOnPublicRoute.mockReturnValue(true);
      emitResult(ValidationResult.MaxOffsetExpired);

      await firstValueFrom(service.checkAuth$());
      await flush();

      expect(dialog.openErrorInfoDialog).not.toHaveBeenCalled();
      expect(oidcSecurityServiceMock.authorize).not.toHaveBeenCalled();
      expect(routerMock.navigate).not.toHaveBeenCalledWith(['/home']);
    });

    it('el rebuig es consumeix un sol cop: un segon checkAuth$ sense esdeveniment torna a fer silent-SSO', async () => {
      emitResult(ValidationResult.MaxOffsetExpired);
      await firstValueFrom(service.checkAuth$());
      await flush();
      jest.clearAllMocks();
      sessionStorage.clear();

      await firstValueFrom(service.checkAuth$());
      await flush();

      expect(dialog.openErrorInfoDialog).not.toHaveBeenCalled();
      expect(oidcSecurityServiceMock.authorize).toHaveBeenCalled();
    });
  });

  // --------------------------------------------------------------------------
  // private helpers
  // --------------------------------------------------------------------------
  it('extractPowersFromClaims retorna l\'array de power', () => {
    const result = (service as any).extractPowersFromClaims(mockUserDataWithClaims);
    expect(result).toEqual(mockUserDataWithClaims.power);
  });

  it('extractPowersFromClaims retorna [] si no hi ha power', () => {
    const result = (service as any).extractPowersFromClaims(mockUserDataNoVCNoCert);
    expect(result).toEqual([]);
  });

});
