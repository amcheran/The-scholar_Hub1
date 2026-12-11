import React from 'react';
import { AlertCircle, RefreshCw, RotateCcw } from 'lucide-react';
import { useAuth } from './AuthContext';
import { AuthPermission } from './authTypes';

interface RequireAuthProps {
  children: React.ReactNode;
  fallback: React.ReactNode;
  allowPublic?: boolean;
  requiredPermission?: AuthPermission;
}

export const RequireAuth: React.FC<RequireAuthProps> = ({
  children,
  fallback,
  allowPublic = false,
  requiredPermission,
}) => {
  const { status, isAuthenticated, error, retrySession, resetSession, can } = useAuth();

  if (allowPublic) {
    return <>{children}</>;
  }

  if (status === 'loading') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center gap-3 text-white px-4">
        <div className="w-8 h-8 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin" />
        <p className="text-xs font-semibold text-slate-300 tracking-wide">
          Verifying session...
        </p>
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-3xl p-6 sm:p-8 shadow-2xl border border-slate-200 text-slate-900 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
              <AlertCircle className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-slate-900">
                Session Verification Interrupted
              </h2>
              <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                {error || 'We could not verify your authentication session.'}
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => void retrySession()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Session</span>
            </button>
            <button
              type="button"
              onClick={() => void resetSession()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold border border-slate-200 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Session</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <>{fallback}</>;
  }

  if (requiredPermission && !can(requiredPermission)) {
    return <>{fallback}</>;
  }

  return <>{children}</>;
};
