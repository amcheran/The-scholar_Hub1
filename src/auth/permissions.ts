import { AuthPermission, AuthRole, AuthState } from './authTypes';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value?: string | null): value is string {
  return Boolean(value && UUID_REGEX.test(value));
}

export function getUserRole(state: AuthState): AuthRole {
  if (state.status !== 'authenticated' || !state.user) {
    return 'anonymous';
  }
  if (state.isGuest || state.user.role === 'guest') {
    return 'guest';
  }
  return 'student';
}

const ROLE_PERMISSIONS: Record<AuthRole, ReadonlySet<AuthPermission>> = {
  student: new Set<AuthPermission>([
    'view:catalog',
    'view:about',
    'save:opportunity',
    'edit:cloud_profile',
    'edit:local_profile',
  ]),
  guest: new Set<AuthPermission>([
    'view:catalog',
    'view:about',
    'edit:local_profile',
  ]),
  anonymous: new Set<AuthPermission>(['view:about']),
};

export function hasPermission(state: AuthState, permission: AuthPermission): boolean {
  const role = getUserRole(state);
  return ROLE_PERMISSIONS[role].has(permission);
}

export function canMutateCloudData(state: AuthState): boolean {
  return (
    state.status === 'authenticated' &&
    !state.isGuest &&
    Boolean(state.user && isValidUuid(state.user.id))
  );
}
