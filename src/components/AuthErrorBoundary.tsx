import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { AuthService } from '../services/authService';

interface AuthErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface AuthErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class AuthErrorBoundary extends Component<
  AuthErrorBoundaryProps,
  AuthErrorBoundaryState
> {
  constructor(props: AuthErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
    };
  }

  static getDerivedStateFromError(error: Error): AuthErrorBoundaryState {
    return {
      hasError: true,
      errorMessage:
        error?.message || 'An unexpected authentication error occurred.',
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('[AuthErrorBoundary] Caught auth layer error:', error, errorInfo);
  }

  handleRetryResetSession = async (): Promise<void> => {
    try {
      AuthService.resetLocalAuthState();
      await AuthService.signOut();
    } catch {
      // Ensure boundary recovery still runs even if network/storage fails
    }

    this.setState({
      hasError: false,
      errorMessage: '',
    });

    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-slate-950 flex items-center justify-center p-4 font-sans">
          <div className="max-w-md w-full bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-200 text-slate-900 space-y-5">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-extrabold text-slate-900 tracking-tight">
                  Authentication Recovery
                </h1>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed break-words">
                  {this.state.errorMessage ||
                    'A problem occurred while rendering the sign-in or session gate.'}
                </p>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 leading-relaxed">
              This can happen if browser storage is restricted in an embedded preview or a session expired. Resetting the session will safely clear local state and reload the sign-in screen.
            </div>

            <button
              type="button"
              onClick={() => void this.handleRetryResetSession()}
              className="w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retry / Reset Session</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
