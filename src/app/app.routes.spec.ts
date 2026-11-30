import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, UrlTree } from '@angular/router';
import { routes } from './app.routes';
import { basicGuard, settingsGuard } from './core/guards/accessLevel.guard';
import { tenantGuard } from './core/guards/tenant.guard';

describe('App Routes', () => {
  it('should contain a default redirect to home', () => {
    const defaultRoute = routes.find(
      (route) => route.path === '' && route.redirectTo === 'home'
    );
    expect(defaultRoute).toBeTruthy();
    expect(defaultRoute?.pathMatch).toBe('full');
  });

  it('should define lazy loading for the home module', () => {
    const homeRoute = routes.find((route) => route.path === 'home');
    expect(homeRoute).toBeTruthy();
    expect(typeof homeRoute?.loadChildren).toBe('function');
  });

  it('should actually load the home module', async () => {
    const homeRoute = routes.find(r => r.path === 'home')!;
    const homeModule = await homeRoute.loadChildren!();
    expect(homeModule).toBeDefined();
  });

  it('should define lazy loading for settings with guards', () => {
    const settingsRoute = routes.find((route) => route.path === 'settings');
    expect(settingsRoute).toBeTruthy();
    expect(settingsRoute?.loadChildren).toBeDefined();
    expect(settingsRoute?.canActivate).toContain(settingsGuard);
  });

  it('should actually load the settings module', async () => {
    const settingsRoute = routes.find(r => r.path === 'settings')!;
    const settingsModule = await settingsRoute.loadChildren!();
    expect(settingsModule).toBeDefined();
  });

  it('should define lazy loading for audit behind the tenant guard (EUD-293)', () => {
    const auditRoute = routes.find((route) => route.path === 'audit');
    expect(auditRoute).toBeTruthy();
    expect(typeof auditRoute?.loadChildren).toBe('function');
    expect(auditRoute?.canActivate).toContain(tenantGuard);
  });

  it('should actually load the audit routes', async () => {
    const auditRoute = routes.find(r => r.path === 'audit')!;
    const auditRoutes = await auditRoute.loadChildren!();
    expect(auditRoutes).toBeDefined();
  });

  it('should define lazy loading for credential-offer', () => {
    const credOfferRoute = routes.find((route) => route.path === 'credential-offer');
    expect(credOfferRoute).toBeTruthy();
    expect(credOfferRoute?.loadChildren).toBeDefined();
  });

  it('should actually load the credential-offer module', async () => {
    const credOfferRoute = routes.find(r => r.path === 'credential-offer')!;
    const module = await credOfferRoute.loadChildren!();
    expect(module).toBeDefined();
  });

  it('should define organization/credentials parent route with guards', () => {
    const parentRoute = routes.find((route) => route.path === 'organization/credentials');
    expect(parentRoute).toBeTruthy();
    expect(parentRoute?.canActivateChild).toContain(basicGuard);
    expect(Array.isArray(parentRoute?.children)).toBe(true);
  });

  it('should define lazy loading for credential management', () => {
    const parentRoute = routes.find((route) => route.path === 'organization/credentials');
    const credManagementRoute = parentRoute?.children?.find((r) => r.path === '');
    expect(credManagementRoute).toBeTruthy();
    expect(typeof credManagementRoute?.loadChildren).toBe('function');
  });

  it('should actually load the credential management module', async () => {
    const parent = routes.find(r => r.path === 'organization/credentials')!;
    const credManagementRoute = parent.children!.find(r => r.path === '')!;
    const module = await credManagementRoute.loadChildren!();
    expect(module).toBeDefined();
  });


  it('should actually load the credential creation module (child of organization/credentials)', async () => {
    const parent = routes.find(r => r.path === 'organization/credentials')!;
    const credCreateRoute = parent.children!.find(r => r.path === 'create')!;
    const module = await credCreateRoute.loadChildren!();
    expect(module).toBeDefined();
  });

  it('redirects the old details page to the list with its drawer open', () => {
    const parentRoute = routes.find((route) => route.path === 'organization/credentials');
    const detailsRoute = parentRoute?.children?.find((r) => r.path === 'details/:id');
    const redirectTo = detailsRoute?.redirectTo as (snapshot: Pick<ActivatedRouteSnapshot, 'params'>) => UrlTree;

    const target = TestBed.runInInjectionContext(() => redirectTo({ params: { id: 'abc-123' } }));

    expect(TestBed.inject(Router).serializeUrl(target)).toBe('/organization/credentials?id=abc-123');
  });

  // EUD-376: the archived view is a route of the list itself (design EUD-303 AD-6), no longer a redirect.
  it('no longer redirects the archived page to the list', () => {
    const parentRoute = routes.find((route) => route.path === 'organization/credentials');
    expect(parentRoute?.children?.some((r) => r.path === 'archived')).toBe(false);
  });

  it('should define lazy loading for credential creation', () => {
    const parentRoute = routes.find((route) => route.path === 'organization/credentials');
    const credCreateRoute = parentRoute?.children?.find((r) => r.path === 'create');
    expect(credCreateRoute).toBeTruthy();
    expect(typeof credCreateRoute?.loadChildren).toBe('function');
  });

  it('should actually load the credential creation module', async () => {
    const parent = routes.find(r => r.path === 'organization/credentials')!;
    const credCreateRoute = parent.children!.find(r => r.path === 'create')!;
    const module = await credCreateRoute.loadChildren!();
    expect(module).toBeDefined();
  });

  it('should define lazy loading for credential creation on behalf', () => {
    const parentRoute = routes.find((route) => route.path === 'organization/credentials');
    const credCreateonBehalfRoute = parentRoute?.children?.find((r) => r.path === 'create-on-behalf');
    expect(credCreateonBehalfRoute).toBeTruthy();
    expect(typeof credCreateonBehalfRoute?.loadChildren).toBe('function');
  });

  it('should actually load the credential creation-on-behalf module', async () => {
    const parent = routes.find(r => r.path === 'organization/credentials')!;
    const credCreateonBehalfRoute = parent.children!.find(r => r.path === 'create-on-behalf')!;
    const module = await credCreateonBehalfRoute.loadChildren!();
    expect(module).toBeDefined();
  });

  it('should redirect wildcard (**) to home', () => {
    const wildcardRoute = routes.find((route) => route.path === '**');
    expect(wildcardRoute).toBeTruthy();
    expect(wildcardRoute?.redirectTo).toBe('home');
  });
});
