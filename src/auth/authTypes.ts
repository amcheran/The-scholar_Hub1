export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated' | 'error';

export type AuthRole = 'student' | 'guest' | 'anonymous';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: AuthRole;
}

export interface AuthState {
  status: AuthStatus;
  user: AuthUser | null;
  isAuthenticated: boolean;
  isGuest: boolean;
  error: string | null;
}

export type AuthPermission =
  | 'view:catalog'
  | 'view:about'
  | 'save:opportunity'
  | 'edit:cloud_profile'
  | 'edit:local_profile';

export interface SignUpResult {
  state: AuthState;
  confirmationRequired: boolean;
  profileError?: string;
}
