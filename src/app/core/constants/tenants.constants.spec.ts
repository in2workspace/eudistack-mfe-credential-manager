import { FALLBACK_TENANT, KNOWN_TENANTS } from './tenants.constants';

describe('tenants.constants', () => {
  it('should include dome-dev2, the DOME DEV2 tenant', () => {
    expect(KNOWN_TENANTS).toContain('dome-dev2');
  });

  it('should have FALLBACK_TENANT among KNOWN_TENANTS', () => {
    expect(KNOWN_TENANTS).toContain(FALLBACK_TENANT);
  });
});
