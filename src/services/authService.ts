import { supabase } from '../lib/supabase';
import { ProfileService } from './profileService';

export interface AuthSessionState {
  isAuthenticated: boolean;
  isGuest: boolean;
  user: {
    id: string;
    email: string;
    fullName: string;
  } | null;
}

export class AuthService {
  /**
   * Check the live Supabase auth session and sync the public profile.
   */
  static async checkCurrentSession(): Promise<AuthSessionState> {
    const { data, error } = await supabase.auth.getSession();
    if (error) {
      throw new Error(error.message);
    }

    const sbUser = data.session?.user;
    if (!sbUser) {
      return {
        isAuthenticated: false,
        isGuest: false,
        user: null,
      };
    }

    const fullName =
      sbUser.user_metadata?.full_name ||
      sbUser.user_metadata?.name ||
      sbUser.email?.split('@')[0] ||
      'Scholar';

    const state: AuthSessionState = {
      isAuthenticated: true,
      isGuest: false,
      user: {
        id: sbUser.id,
        email: sbUser.email || '',
        fullName,
      },
    };
    await this.syncUserProfileWithAuth(state.user!);
    return state;
  }
  /**
   * Listen to Supabase auth state changes
   */
  static onAuthStateChange(callback: (state: AuthSessionState) => void) {
    return supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        const sbUser = session.user;
        const fullName =
          sbUser.user_metadata?.full_name ||
          sbUser.user_metadata?.name ||
          sbUser.email?.split('@')[0] ||
          'Scholar';

        const state: AuthSessionState = {
          isAuthenticated: true,
          isGuest: false,
          user: {
            id: sbUser.id,
            email: sbUser.email || '',
            fullName,
          },
        };
        this.syncUserProfileWithAuth(state.user!);
        callback(state);
      } else {
        callback({
          isAuthenticated: false,
          isGuest: false,
          user: null,
        });
      }
    });
  }

  /**
   * Sign In with Email & Password
   */
  static async signIn(email: string, password: string): Promise<AuthSessionState> {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      throw new Error('Please enter both email and password.');
    }

    try {
      console.log("testing 123");
      const { data, error } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
        
      });
        console.log(data, "testing data");

      if (error) {
        // If Supabase rejected, throw error to let user know
        throw new Error(error.message || 'Failed to sign in. Please check your credentials.');
      }

      if (data?.session?.user) {
        const fullName =
          data.session.user.user_metadata?.full_name ||
          data.session.user.user_metadata?.name ||
          trimmedEmail.split('@')[0] ||
          'Scholar';

        const sessionState: AuthSessionState = {
          isAuthenticated: true,
          isGuest: false,
          user: {
            id: data.session.user.id,
            email: data.session.user.email || trimmedEmail,
            fullName,
          },
        };

        this.syncUserProfileWithAuth(sessionState.user!);
        return sessionState;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Sign in failed.';
      throw new Error(msg);
    }

    throw new Error('Sign in failed. Please try again.');
  }

  /**
   * Sign Up with Email & Password
   */
  static async signUp(
    email: string,
    password: string,
    fullName?: string
  ): Promise<{ state: AuthSessionState; confirmationRequired: boolean }> {
    const trimmedEmail = email.trim();
    const cleanName = fullName?.trim() || trimmedEmail.split('@')[0] || 'Scholar';

    if (!trimmedEmail || !password) {
      throw new Error('Please enter both email and password.');
    }
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters long.');
    }

    try {
      const { data, error } = await supabase.auth.signUp({
        email: trimmedEmail,
        password,
        options: {
          data: {
            full_name: cleanName,
          },
        },
      });

      if (error) {
        throw new Error(error.message || 'Failed to register account.');
      }

      const user = data?.user;
      const isConfirmed = Boolean(data?.session || user?.confirmed_at);
      const authenticatedUser = data?.session?.user;

      const sessionState: AuthSessionState = {
        isAuthenticated: Boolean(authenticatedUser),
        isGuest: false,
        user: {
          id: authenticatedUser?.id || '',
          email: authenticatedUser?.email || trimmedEmail,
          fullName:
            authenticatedUser?.user_metadata?.full_name ||
            authenticatedUser?.user_metadata?.name ||
            cleanName,
        },
      };

      if (authenticatedUser) {
        this.syncUserProfileWithAuth(sessionState.user!);
      }

      return {
        state: sessionState,
        confirmationRequired: !isConfirmed && !data?.session,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Registration failed.';
      throw new Error(msg);
    }
  }

  /**
   * Continue as Guest / Quick Demo Entry
   */
  static signInAsGuest(): AuthSessionState {
    const guestUser = {
      id: `guest_${Date.now()}`,
      email: 'guest@scholarhub.app',
      fullName: 'Guest Scholar',
    };

    const sessionState: AuthSessionState = {
      isAuthenticated: true,
      isGuest: true,
      user: guestUser,
    };

    return sessionState;
  }

  /**
   * Sign Out
   */
  static async signOut(): Promise<void> {
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw new Error(error.message);
    }
  }

  /**
   * Synchronize active auth user info into Supabase public.profiles
   */
  private static async syncUserProfileWithAuth(
    user: { id: string; email: string; fullName: string }
  ): Promise<void> {
    try {
      await ProfileService.fetchUserProfile(user.id);
    } catch (e) {
      console.warn('Error syncing profile with Supabase public.profiles:', e);
    }
  }
}
