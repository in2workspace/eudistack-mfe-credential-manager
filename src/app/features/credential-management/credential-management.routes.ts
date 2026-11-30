import { Routes } from '@angular/router';
import { CredentialManagementComponent } from './credential-management.component';

export default [
  {
    path: '',
    component: CredentialManagementComponent,
  },
  // The archived view is the same list in another mode (design EUD-303 AD-6).
  {
    path: 'archived',
    component: CredentialManagementComponent,
    data: { mode: 'archived' },
  },
] as Routes;
