import routes from './credential-management.routes';
import { CredentialManagementComponent } from './credential-management.component';

describe('Credential Management Routes', () => {
  it('serves the credential list at the feature root, in its main view', () => {
    const rootRoute = routes.find(r => r.path === '');

    expect(rootRoute).toBeTruthy();
    expect(rootRoute!.component).toBe(CredentialManagementComponent);
    expect(rootRoute!.data?.['mode']).toBeUndefined();
  });

  // EUD-376: the archived view is the same list in another mode (design EUD-303 AD-6).
  it('serves the same list in its archived mode at archived', () => {
    const archivedRoute = routes.find(r => r.path === 'archived');

    expect(archivedRoute).toBeTruthy();
    expect(archivedRoute!.component).toBe(CredentialManagementComponent);
    expect(archivedRoute!.data).toEqual({ mode: 'archived' });
  });

  it('no longer exposes a standalone details page — the drawer replaced it', () => {
    expect(routes.some(r => r.path?.startsWith('details'))).toBe(false);
  });
});
