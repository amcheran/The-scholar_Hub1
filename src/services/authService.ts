import type { User } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { ProfileService } from './profileService';
import { AuthState, AuthUser, SignUpResult } from '../auth/authTypes';
import { isValidUuid } from '../auth/permissions';
import {
  safeLocalStorage,
  safeSessionStorage,
  safeGetOrigin,
  safeRemoveItemsByPrefixes,
} from '../utils/safeStorage';

const GUEST_STORAGE_KEY = 'scholarhub_guest_mode';
const LEGACY_AUTH_STORAGE_KEY = 'scholarhub_auth_session';

export const UNAUTHENTICATED_STATE: AuthState = {
  status: 'unauthenticated',
  user: null,
  isAuthenticated: false,
  isGuest: false,
  error: null,
};

export const GUEST_AUTH_STATE: AuthState = {
  status: 'authenticated',
  user: {
    id: 'guest_user',
    email: 'guest@scholarhub.app',
    fullName: 'Guest Scholar',
    role: 'guest',
  },
  isAuthenticated: true,
  isGuest: true,
  error: null,
};

function mapSupabaseUser(sbUser: User | null | undefined, fallbackName?: string): AuthUser | null {
  if (!sbUser || !isValidUuid(sbUser.id)) {
    return null;
  }

  const email = sbUser.email || '';
  const metaName =
    typeof sbUser.user_metadata?.full_name === 'string'
      ? sbUser.user_metadata.full_name
      : typeof sbUser.user_metadata?.name === 'string'
      ? sbUser.user_metadata.name
      : '';

  const fullName = metaName.trim() || fallbackName?.trim() || email.split('@')[0] || 'Scholar';

  return {
    id: sbUser.id,
    email,
    fullName,
    role: 'student',
  };
}

function isAuthRejectionStatus(status?: number, message?: string): boolean {
  if (status === 401 || status === 403) return true;
  const lower = (message || '').toLowerCase();
  return (
    lower.includes('invalid jwt') ||
    lower.includes('jwt expired') ||
    lower.includes('refresh token') ||
    lower.includes('session_not_found') ||
    lower.includes('user from sub claim in jwt does not exist')
  );
}

export class AuthService {
  /**
   * Synchronously check safe guest mode flag only.
   * Authenticated user sessions are always validated asynchronously via Supabase.
   */
  static getInitialStoredState(): AuthState | null {
    safeLocalStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    const isGuest = safeLocalStorage.getItem(GUEST_STORAGE_KEY) === 'true';
    if (isGuest) {
      return GUEST_AUTH_STATE;
    }
    return null;
  }

  private static setGuestFlag(enabled: boolean): void {
    if (enabled) {
      safeLocalStorage.setItem(GUEST_STORAGE_KEY, 'true');
    } else {
      safeLocalStorage.removeItem(GUEST_STORAGE_KEY);
    }
    safeLocalStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
  }

  /**
   * Clear all local auth & session cache safely without throwing inside iframes.
   */
  static resetLocalAuthState(): void {
    this.setGuestFlag(false);
    safeLocalStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    safeSessionStorage.removeItem(LEGACY_AUTH_STORAGE_KEY);
    safeRemoveItemsByPrefixes(['sb-', 'scholarhub_']);
  }

  /**
   * Initialize and validate session cleanly.
   * Never throws unhandled errors; converts 401/403/missing sessions into explicit AuthState.
   */
  static async initializeSession(): Promise<AuthState> {
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();

      if (sessionError) {
        if (isAuthRejectionStatus(sessionError.status, sessionError.message)) {
          await this.safeSilentSignOut();
          return this.getInitialStoredState() || UNAUTHENTICATED_STATE;
        }
        return {
          status: 'error',
          user: null,
          isAuthenticated: false,
          isGuest: false,
          error: sessionError.message || 'Unable to verify authentication session.',
        };
      }

      const activeSession = sessionData?.session;
      if (!activeSession?.user) {
        return this.getInitialStoredState() || UNAUTHENTICATED_STATE;
      }

      // Validate token with server; gracefully degrade on 401/403 or stale JWT
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) {
        if (isAuthRejectionStatus(userError.status, userError.message)) {
          await this.safeSilentSignOut();
          return UNAUTHENTICATED_STATE;
        }
        // Network issue while cached session user exists: use session user cautiously or report error
        const fallbackUser = mapSupabaseUser(activeSession.user);
        if (!fallbackUser) {
          return UNAUTHENTICATED_STATE;
        }
        return {
          status: 'authenticated',
          user: fallbackUser,
          isAuthenticated: true,
          isGuest: false,
          error: null,
        };
      }

      const authUser = mapSupabaseUser(userData?.user || activeSession.user);
      if (!authUser) {
        await this.safeSilentSignOut();
        return UNAUTHENTICATED_STATE;
      }

      this.setGuestFlag(false);
      await this.syncUserProfileWithAuth(authUser);

      return {
        status: 'authenticated',
        user: authUser,
        isAuthenticated: true,
        isGuest: false,
        error: null,
      };
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected error initializing authentication.';
      const guestFallback = this.getInitialStoredState();
      if (guestFallback) return guestFallback;

      return {
        status: 'error',
        user: null,
        isAuthenticated: false,
        isGuest: false,
        error: message,
      };
    }
  }

  /**
   * Subscribe to Supabase auth state changes safely. Returns an unsubscribe callback.
   */
  static subscribeToAuthChanges(callback: (state: AuthState) => void): () => void {
    try {
      const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
        try {
          if (session?.user) {
            const authUser = mapSupabaseUser(session.user);
            if (!authUser) {
              callback(UNAUTHENTICATED_STATE);
              return;
            }
            this.setGuestFlag(false);
            await this.syncUserProfileWithAuth(authUser);
            callback({
              status: 'authenticated',
              user: authUser,
              isAuthenticated: true,
              isGuest: false,
              error: null,
            });
          } else if (event === 'SIGNED_OUT') {
            this.setGuestFlag(false);
            callback(UNAUTHENTICATED_STATE);
          }
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'Session synchronization error.';
          callback({
            status: 'error',
            user: null,
            isAuthenticated: false,
            isGuest: false,
            error: message,
          });
        }
      });

      return () => {
        try {
          data?.subscription?.unsubscribe?.();
        } catch {
          // ignore unsubscribe failure
        }
      };
    } catch (err: unknown) {
      console.warn('Could not subscribe to Supabase auth changes:', err);
      return () => {};
    }
  }

  /**
   * Sign In with Email & Password (single clean request, explicit error normalization)
   */
  static async signIn(email: string, password: string): Promise<AuthState> {
    const trimmedEmail = (email || '').trim();
    if (!trimmedEmail || !password) {
      throw new Error('Please enter both email and password.');
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: trimmedEmail,
      password,
    });

    if (error) {
      if (error.message?.toLowerCase().includes('email not confirmed')) {
        throw new Error(
          'Your email address has not been confirmed yet. Please check your inbox for the verification link or resend it below.'
        );
      }
      throw new Error(error.message || 'Failed to sign in. Please check your credentials.');
    }

    const authUser = mapSupabaseUser(data?.user);
    if (!authUser || !data?.session) {
      throw new Error('Sign in did not return an active session. Please try again.');
    }

    this.setGuestFlag(false);
    await this.syncUserProfileWithAuth(authUser);

    return {
      status: 'authenticated',
      user: authUser,
      isAuthenticated: true,
      isGuest: false,
      error: null,
    };
  }

  /**
   * Sign Up with Email & Password
   */
  static async signUp(
    email: string,
    password: string,
    fullName?: string
  ): Promise<SignUpResult> {
    const trimmedEmail = (email || '').trim();
    const cleanName = fullName?.trim() || trimmedEmail.split('@')[0] || 'Scholar';

    if (!trimmedEmail || !password) {
      throw new Error('Please enter both email and password.');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }

    const redirectOrigin = safeGetOrigin();
    const { data, error } = await supabase.auth.signUp({
      email: trimmedEmail,
      password,
      options: {
        data: {
          full_name: cleanName,
        },
        ...(redirectOrigin ? { emailRedirectTo: redirectOrigin } : {}),
      },
    });

    if (error) {
      throw new Error(error.message || 'Failed to register account.');
    }

    const sbUser = data?.user;
    if (!sbUser) {
      throw new Error('Account registration did not return a user record. Please try again.');
    }

    // Supabase returns empty identities when email already exists and confirmation is enabled
    if (Array.isArray(sbUser.identities) && sbUser.identities.length === 0) {
      throw new Error('An account with this email already exists. Please switch to Sign In.');
    }

    // If email confirmation is required, session is null until email verification completes
    if (!data?.session) {
      return {
        state: UNAUTHENTICATED_STATE,
        confirmationRequired: true,
      };
    }

    const authUser = mapSupabaseUser(sbUser, cleanName);
    if (!authUser) {
      return {
        state: UNAUTHENTICATED_STATE,
        confirmationRequired: true,
      };
    }

    this.setGuestFlag(false);
    const profileSync = await this.syncUserProfileWithAuth(authUser);

    return {
      state: {
        status: 'authenticated',
        user: authUser,
        isAuthenticated: true,
        isGuest: false,
        error: null,
      },
      confirmationRequired: false,
      profileError: profileSync.error,
    };
  }

  /**
   * Resend verification email for unconfirmed accounts
   */
  static async resendConfirmationEmail(email: string): Promise<void> {
    const trimmedEmail = (email || '').trim();
    if (!trimmedEmail) {
      throw new Error('Please enter your email address first.');
    }

    const redirectOrigin = safeGetOrigin();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: trimmedEmail,
      options: redirectOrigin ? { emailRedirectTo: redirectOrigin } : undefined,
    });

    if (error) {
      throw new Error(error.message || 'Could not resend confirmation email.');
    }
  }

  /**
   * Continue as Guest / Quick Demo Entry (local-only, isolated from Supabase)
   */
  static signInAsGuest(): AuthState {
    this.setGuestFlag(true);
    return GUEST_AUTH_STATE;
  }

  /**
   * Sign Out cleanly
   */
  static async signOut(): Promise<AuthState> {
    await this.safeSilentSignOut();
    return UNAUTHENTICATED_STATE;
  }

  private static async safeSilentSignOut(): Promise<void> {
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      // Ignore network or storage errors during local session cleanup
    } finally {
      this.resetLocalAuthState();
    }
  }

  /**
   * Synchronize active authenticated Supabase user into `public.profiles`
   */
  private static async syncUserProfileWithAuth(
    user: AuthUser
  ): Promise<{ success: boolean; error?: string }> {
    try {
      const result = await ProfileService.ensureUserProfile(user.id, user.email, user.fullName);
      return { success: result.success, error: result.error };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error syncing profile with Supabase';
      console.warn('Error syncing profile with Supabase public.profiles:', msg);
      return { success: false, error: msg };
    }
  }
}