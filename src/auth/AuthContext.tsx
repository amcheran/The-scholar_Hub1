import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { AuthPermission, AuthState, SignUpResult } from './authTypes';
import { hasPermission } from './permissions';
import { AuthService, UNAUTHENTICATED_STATE } from '../services/authService';

interface AuthContextValue extends AuthState {
  signIn: (email: string, password: string) => Promise<AuthState>;
  signUp: (email: string, password: string, fullName?: string) => Promise<SignUpResult>;
  resendConfirmation: (email: string) => Promise<void>;
  signInAsGuest: () => AuthState;
  signOut: () => Promise<void>;
  retrySession: () => Promise<AuthState>;
  resetSession: () => Promise<void>;
  clearError: () => void;
  can: (permission: AuthPermission) => boolean;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const INITIAL_LOADING_STATE: AuthState = {
  status: 'loading',
  user: null,
  isAuthenticated: false,
  isGuest: false,
  error: null,
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authState, setAuthState] = useState<AuthState>(() => {
    try {
      const guestState = AuthService.getInitialStoredState();
      if (guestState) return guestState;
    } catch {
      // Never throw synchronously during initial state setup
    }
    return INITIAL_LOADING_STATE;
  });

  const retrySession = useCallback(async (): Promise<AuthState> => {
    setAuthState((prev) => ({
      ...prev,
      status: 'loading',
      error: null,
    }));

    const nextState = await AuthService.initializeSession();
    setAuthState(nextState);
    return nextState;
  }, []);

  useEffect(() => {
    let isMounted = true;

    AuthService.initializeSession()
      .then((initialState) => {
        if (isMounted) {
          setAuthState(initialState);
        }
      })
      .catch((err: unknown) => {
        if (!isMounted) return;
        const message =
          err instanceof Error ? err.message : 'Failed to initialize authentication session.';
        setAuthState({
          status: 'error',
          user: null,
          isAuthenticated: false,
          isGuest: false,
          error: message,
        });
      });

    const unsubscribe = AuthService.subscribeToAuthChanges((nextState) => {
      if (isMounted) {
        setAuthState(nextState);
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string): Promise<AuthState> => {
    const nextState = await AuthService.signIn(email, password);
    setAuthState(nextState);
    return nextState;
  }, []);

  const signUp = useCallback(
    async (email: string, password: string, fullName?: string): Promise<SignUpResult> => {
      const result = await AuthService.signUp(email, password, fullName);
      if (result.state.isAuthenticated) {
        setAuthState(result.state);
      }
      return result;
    },
    []
  );

  const resendConfirmation = useCallback(async (email: string): Promise<void> => {
    await AuthService.resendConfirmationEmail(email);
  }, []);

  const signInAsGuest = useCallback((): AuthState => {
    const guestState = AuthService.signInAsGuest();
    setAuthState(guestState);
    return guestState;
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    const clearedState = await AuthService.signOut();
    setAuthState(clearedState);
  }, []);

  const resetSession = useCallback(async (): Promise<void> => {
    AuthService.resetLocalAuthState();
    await AuthService.signOut();
    setAuthState(UNAUTHENTICATED_STATE);
  }, []);

  const clearError = useCallback(() => {
    setAuthState((prev) => ({
      ...prev,
      status: prev.isAuthenticated ? 'authenticated' : 'unauthenticated',
      error: null,
    }));
  }, []);

  const can = useCallback(
    (permission: AuthPermission) => hasPermission(authState, permission),
    [authState]
  );

  const contextValue = useMemo<AuthContextValue>(
    () => ({
      ...authState,
      signIn,
      signUp,
      resendConfirmation,
      signInAsGuest,
      signOut,
      retrySession,
      resetSession,
      clearError,
      can,
    }),
    [
      authState,
      signIn,
      signUp,
      resendConfirmation,
      signInAsGuest,
      signOut,
      retrySession,
      resetSession,
      clearError,
      can,
    ]
  );

  return <AuthContext.Provider value={contextValue}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
