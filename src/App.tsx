import React, { useState, useEffect, useMemo, useTransition, useCallback } from 'react';
import { Navbar, NavTab } from './components/Navbar';
import { ExploreView } from './components/ExploreView';
import { TrackerView } from './components/TrackerView';
import { ProfileView } from './components/ProfileView';
import { AboutView } from './components/AboutView';
import { Footer } from './components/Footer';
import { ApplyModal } from './components/ApplyModal';
import { MatchBreakdownModal } from './components/MatchBreakdownModal';
import { ToastProvider, useToast } from './components/Toast';
import { AuthWall } from './components/AuthWall';
import { AuthErrorBoundary } from './components/AuthErrorBoundary';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { RequireAuth } from './auth/RequireAuth';
import { isValidUuid } from './auth/permissions';
import { safePushState } from './utils/safeStorage';
import {
  ProfileService,
  DEFAULT_EMPTY_PROFILE,
  getGuestProfile,
} from './services/profileService';
import { fetchOpportunitiesFromSupabase } from './services/opportunitiesService';
import {
  fetchSavedOpportunitiesFromSupabase,
  saveOpportunityToSupabase,
  removeOpportunityFromSupabase,
  updateOpportunityStatusInSupabase,
} from './services/savedOpportunitiesService';
import {
  UserProfile,
  Opportunity,
  SavedApplication,
  ApplicationStatus,
} from './types';
import { useNetworkStatus } from './hooks/useNetworkStatus';
import { WifiOff } from 'lucide-react';

function resolveTabFromLocation(): NavTab {
  if (typeof window === 'undefined') return 'explore';
  try {
    const path = window.location?.pathname || '';
    const hash = window.location?.hash || '';
    if (path === '/about' || hash === '#about') return 'about';
    if (path === '/tracker' || hash === '#tracker') return 'tracker';
    if (path === '/profile' || hash === '#profile') return 'profile';
  } catch {
    // Ignore restricted location reads in sandboxed frames
  }
  return 'explore';
}

function ScholarHubContent() {
  const { showToast } = useToast();
  const auth = useAuth();
  const [, startTransition] = useTransition();

  // Live Database state: Profile & Saved Applications
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_EMPTY_PROFILE);
  const [savedApplications, setSavedApplications] = useState<SavedApplication[]>([]);

  // Dynamic opportunities fetched from Supabase
  const [opportunities, setOpportunities] = useState<Opportunity[]>([]);
  const [isLoadingOpportunities, setIsLoadingOpportunities] = useState<boolean>(true);
  const [opportunityError, setOpportunityError] = useState<string | null>(null);

  // Navigation tab state with /about route support
  const [currentTab, setCurrentTab] = useState<NavTab>(() => resolveTabFromLocation());

  // Modal active states
  const [applyModalOpp, setApplyModalOpp] = useState<Opportunity | null>(null);
  const [matchModalOpp, setMatchModalOpp] = useState<Opportunity | null>(null);

  // Fetch opportunities catalog
  const loadOpportunities = useCallback(async () => {
    setIsLoadingOpportunities(true);
    setOpportunityError(null);
    try {
      const data = await fetchOpportunitiesFromSupabase();
      setOpportunities(data);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Failed to fetch opportunities from Supabase';
      console.error('Error fetching opportunities from Supabase:', message);
      setOpportunityError(message);
    } finally {
      setIsLoadingOpportunities(false);
    }
  }, []);

  useEffect(() => {
    void loadOpportunities();
  }, [loadOpportunities]);

  // Load user profile & saved opportunities from Supabase
  const loadUserDataFromSupabase = useCallback(async (userId: string) => {
    if (!isValidUuid(userId)) return;
    try {
      const [liveProfile, liveSaved] = await Promise.all([
        ProfileService.fetchUserProfile(userId),
        fetchSavedOpportunitiesFromSupabase(userId),
      ]);

      if (liveProfile) {
        setProfile(liveProfile);
      }
      if (Array.isArray(liveSaved)) {
        setSavedApplications(liveSaved);
      }
    } catch (err) {
      console.warn('Error loading user data from Supabase:', err);
    }
  }, []);

  // Synchronize user data cleanly whenever AuthContext state changes
  useEffect(() => {
    if (auth.status === 'authenticated' && !auth.isGuest && isValidUuid(auth.user?.id)) {
      void loadUserDataFromSupabase(auth.user.id);
    } else if (auth.status === 'authenticated' && auth.isGuest) {
      setProfile(getGuestProfile());
      setSavedApplications([]);
    } else if (auth.status === 'unauthenticated' || auth.status === 'error') {
      setProfile(DEFAULT_EMPTY_PROFILE);
      setSavedApplications([]);
    }
  }, [auth.status, auth.isGuest, auth.user?.id, loadUserDataFromSupabase]);

  // Quick lookup set of tracked opportunity IDs
  const trackedOppIdSet = useMemo(() => {
    return new Set(savedApplications.map((app) => app.opportunityId));
  }, [savedApplications]);

  // Listen to browser forward/back history events
  useEffect(() => {
    const handlePopState = () => {
      setCurrentTab(resolveTabFromLocation());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Tab change with smooth transition and iframe-safe URL pushState synchronization
  const handleTabChange = useCallback((tab: NavTab) => {
    startTransition(() => {
      setCurrentTab(tab);
      const targetPath = tab === 'about' ? '/about' : tab === 'explore' ? '/' : `/${tab}`;
      safePushState({ tab }, targetPath);
      try {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        // Ignore restricted scroll inside sandboxed frames
      }
    });
  }, []);

  // Sign out cleanly via AuthContext
  const handleSignOut = useCallback(async () => {
    await auth.signOut();
    setProfile(DEFAULT_EMPTY_PROFILE);
    setSavedApplications([]);
    setCurrentTab('explore');
    safePushState({ tab: 'explore' }, '/');
    showToast('Signed Out', 'You have been signed out of ScholarHub.', 'info');
  }, [auth, showToast]);

  // Toggle Save/Bookmark from Explore Card
  const handleToggleSave = async (opportunityId: string) => {
    const opp = opportunities.find((o) => o.id === opportunityId);
    const title = opp ? opp.title : 'Opportunity';

    if (!auth.can('save:opportunity') || !isValidUuid(auth.user?.id)) {
      showToast(
        'Sign In Required',
        'Please sign in or create an account to bookmark scholarships.',
        'warning'
      );
      if (auth.isGuest) {
        await auth.signOut();
      }
      handleTabChange('explore');
      return;
    }

    const userId = auth.user.id;
    const isCurrentlySaved = trackedOppIdSet.has(opportunityId);

    if (isCurrentlySaved) {
      const removeResult = await removeOpportunityFromSupabase(userId, opportunityId);
      if (!removeResult.success) {
        showToast(
          'Unable to Remove Bookmark',
          removeResult.error || 'Failed to remove scholarship from saved list.',
          'error'
        );
        return;
      }

      const liveSaved = await fetchSavedOpportunitiesFromSupabase(userId);
      setSavedApplications(liveSaved);
      showToast(
        'Removed from Tracker',
        `Removed "${title}" from your saved scholarships (${liveSaved.length} saved).`,
        'info'
      );
    } else {
      const saveResult = await saveOpportunityToSupabase(userId, opportunityId);
      if (!saveResult.success) {
        showToast(
          'Unable to Save Bookmark',
          saveResult.error || 'Failed to save scholarship. Please try again.',
          'error'
        );
        return;
      }

      const liveSaved = await fetchSavedOpportunitiesFromSupabase(userId);
      setSavedApplications(liveSaved);
      showToast(
        'Saved to Tracker',
        `Added "${title}" to your saved scholarships (${liveSaved.length} total saved).`,
        'success'
      );
    }
  };

  // Direct Apply modal tracking action
  const handleTrackApplication = async (opportunityId: string, _status: 'In Progress') => {
    const opp = opportunities.find((o) => o.id === opportunityId);
    const title = opp ? opp.title : 'Opportunity';

    if (!auth.can('save:opportunity') || !isValidUuid(auth.user?.id)) {
      showToast(
        'Sign In Required',
        'Please sign in or create an account to track applications.',
        'warning'
      );
      if (auth.isGuest) {
        await auth.signOut();
      }
      handleTabChange('explore');
      return;
    }

    const userId = auth.user.id;
    const saveResult = await saveOpportunityToSupabase(userId, opportunityId);
    if (!saveResult.success) {
      showToast(
        'Unable to Track',
        saveResult.error || 'Failed to add application to tracker.',
        'error'
      );
      return;
    }

    const liveSaved = await fetchSavedOpportunitiesFromSupabase(userId);
    setSavedApplications(liveSaved);
    showToast(
      'Added to Tracker',
      `"${title}" is now active in your application tracker (${liveSaved.length} total saved).`,
      'success'
    );
  };

  // Tracker status change
  const handleUpdateStatus = async (appId: string, status: ApplicationStatus) => {
    const app = savedApplications.find((a) => a.id === appId);
    if (!app) return;
    const userId = isValidUuid(auth.user?.id) ? auth.user.id : undefined;

    setSavedApplications((prev) =>
      prev.map((a) =>
        a.id === appId
          ? {
              ...a,
              status,
              progress:
                status === 'Submitted'
                  ? 100
                  : status === 'In Progress'
                  ? Math.max(a.progress, 33)
                  : a.progress,
              updatedAt: new Date().toISOString(),
            }
          : a
      )
    );
    showToast(
      'Application Status Updated',
      `Moved to "${status}" column in your Tracker.`,
      'success'
    );

    if (userId) {
      await updateOpportunityStatusInSupabase(userId, app.opportunityId, status, app.notes);
      const refreshed = await fetchSavedOpportunitiesFromSupabase(userId);
      setSavedApplications(refreshed);
    }
  };

  // Tracker progress slider change
  const handleUpdateProgress = async (appId: string, progress: number) => {
    const app = savedApplications.find((a) => a.id === appId);
    if (!app) return;
    const userId = isValidUuid(auth.user?.id) ? auth.user.id : undefined;

    let derivedStatus = app.status;
    if (progress === 100) derivedStatus = 'Submitted';
    else if (progress > 0 && derivedStatus === 'Saved') derivedStatus = 'In Progress';
    else if (progress === 0 && derivedStatus === 'In Progress') derivedStatus = 'Saved';

    setSavedApplications((prev) =>
      prev.map((a) =>
        a.id === appId
          ? {
              ...a,
              progress,
              status: derivedStatus,
              updatedAt: new Date().toISOString(),
            }
          : a
      )
    );

    if (progress === 100) {
      showToast('Application Complete!', '100% progress achieved. Marked as Submitted.', 'success');
    }

    if (userId) {
      await updateOpportunityStatusInSupabase(userId, app.opportunityId, derivedStatus, app.notes);
    }
  };

  // Step checklist toggle
  const handleToggleStep = (appId: string, stepId: string) => {
    setSavedApplications((prev) =>
      prev.map((a) => {
        if (a.id !== appId) return a;
        const updatedSteps = a.steps.map((s) => (s.id === stepId ? { ...s, done: !s.done } : s));
        const completedCount = updatedSteps.filter((s) => s.done).length;
        const progressPercent = Math.round((completedCount / updatedSteps.length) * 100);
        let status = a.status;
        if (progressPercent === 100) status = 'Submitted';
        else if (progressPercent > 0 && status === 'Saved') status = 'In Progress';

        return {
          ...a,
          steps: updatedSteps,
          progress: progressPercent,
          status,
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  // Notes update
  const handleUpdateNotes = async (appId: string, notes: string) => {
    const app = savedApplications.find((a) => a.id === appId);
    if (!app) return;
    const userId = isValidUuid(auth.user?.id) ? auth.user.id : undefined;

    setSavedApplications((prev) =>
      prev.map((a) => (a.id === appId ? { ...a, notes, updatedAt: new Date().toISOString() } : a))
    );
    showToast('Notes Saved', 'Personal application notes updated successfully.', 'info');

    if (userId) {
      await updateOpportunityStatusInSupabase(userId, app.opportunityId, app.status, notes);
    }
  };

  // Tracker delete
  const handleRemoveApplication = async (appId: string) => {
    const app = savedApplications.find((a) => a.id === appId);
    if (!app) return;
    if (!auth.can('save:opportunity') || !isValidUuid(auth.user?.id)) return;

    const userId = auth.user.id;
    const removeResult = await removeOpportunityFromSupabase(userId, app.opportunityId);

    if (!removeResult.success) {
      showToast('Failed to Remove', removeResult.error || 'Database delete failed.', 'error');
      return;
    }

    const liveSaved = await fetchSavedOpportunitiesFromSupabase(userId);
    setSavedApplications(liveSaved);
    showToast('Application Removed', 'Opportunity removed from your saved tracker.', 'info');
  };

  // Profile save
  const handleSaveProfile = async (newProfile: UserProfile) => {
    const configured: UserProfile = { ...newProfile, isConfigured: true };

    const saveResult = await ProfileService.saveUserProfile(configured);
    if (saveResult.success && saveResult.data) {
      setProfile(saveResult.data);
      if (saveResult.error) {
        showToast('Saved Locally', saveResult.error, 'info');
      } else {
        showToast(
          'Profile Saved',
          `Preferences updated. Scholarship matches rescored for your ${
            saveResult.data.major || 'selected'
          } field.`,
          'success'
        );
      }
    } else {
      setProfile(configured);
      showToast(
        'Unable to Save to Cloud',
        saveResult.error || 'Could not save profile to database.',
        'error'
      );
    }
  };

  // Refresh opportunities and live user data
  const handleResetDatabase = async () => {
    await loadOpportunities();
    if (auth.status === 'authenticated' && !auth.isGuest && isValidUuid(auth.user?.id)) {
      await loadUserDataFromSupabase(auth.user.id);
    }
    showToast(
      'Listings Refreshed',
      'Latest scholarship opportunities and saved tracker items have been refreshed.',
      'info'
    );
  };

  const isOnline = useNetworkStatus();

  return (
    <AuthErrorBoundary onReset={() => void auth.resetSession()}>
      <RequireAuth
        allowPublic={currentTab === 'about'}
        fallback={
          <AuthWall
            onAuthenticated={(newState) => {
              showToast(
                newState.isGuest ? 'Welcome to ScholarHub' : 'Welcome back!',
                newState.isGuest
                  ? 'Entered preview mode. Complete your profile preferences to unlock personalized match scores.'
                  : 'Signed in successfully. Your saved scholarships and profile preferences are ready.',
                'success'
              );
            }}
            onNavigate={handleTabChange}
          />
        }
      >
        <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans selection:bg-emerald-100 selection:text-emerald-900">
          {/* Offline Connectivity Notification Banner */}
          {!isOnline && (
            <div className="bg-amber-600 text-white text-xs font-semibold py-2 px-4 text-center flex items-center justify-center gap-2 shadow-xs z-50">
              <WifiOff className="w-3.5 h-3.5" />
              <span>
                You are currently offline. Cached opportunities and saved tracker items are fully
                available!
              </span>
            </div>
          )}

          {/* Navigation Header & Mobile Bottom Bar */}
          <Navbar
            currentTab={currentTab}
            onTabChange={handleTabChange}
            savedCount={savedApplications.length}
            profile={profile}
            onSignOut={auth.isAuthenticated ? () => void handleSignOut() : undefined}
            isAuthenticated={auth.isAuthenticated}
            onSignIn={() => {
              void auth.signOut().then(() => {
                handleTabChange('explore');
              });
            }}
          />

          {/* Main Content Area */}
          <main
            className={`flex-1 max-w-6xl w-full mx-auto pb-24 md:pb-12 transition-all ${
              currentTab === 'explore' ? 'px-0 pt-0' : 'px-4 sm:px-6 py-6'
            }`}
          >
            {currentTab === 'explore' && (
              <ExploreView
                opportunities={opportunities}
                isLoading={isLoadingOpportunities}
                error={opportunityError}
                onRetry={loadOpportunities}
                profile={profile}
                savedApplications={savedApplications}
                onToggleSave={handleToggleSave}
                onApplyClick={(opp) => setApplyModalOpp(opp)}
                onMatchClick={(opp) => setMatchModalOpp(opp)}
                onGoToProfile={() => handleTabChange('profile')}
                onGoToAbout={() => handleTabChange('about')}
              />
            )}

            {currentTab === 'tracker' && (
              <TrackerView
                applications={savedApplications}
                opportunities={opportunities}
                profile={profile}
                onUpdateStatus={handleUpdateStatus}
                onUpdateProgress={handleUpdateProgress}
                onToggleStep={handleToggleStep}
                onUpdateNotes={handleUpdateNotes}
                onRemoveApplication={handleRemoveApplication}
                onApplyClick={(opp) => setApplyModalOpp(opp)}
                onGoToExplore={() => handleTabChange('explore')}
              />
            )}

            {currentTab === 'profile' && (
              <ProfileView
                profile={profile}
                opportunities={opportunities}
                onSaveProfile={handleSaveProfile}
                onResetDatabase={handleResetDatabase}
                onGoToExplore={() => handleTabChange('explore')}
                onSignOut={() => void handleSignOut()}
              />
            )}

            {currentTab === 'about' && (
              <AboutView
                onGoToExplore={() => handleTabChange('explore')}
                onGoToProfile={() => handleTabChange('profile')}
              />
            )}
          </main>

          {/* Student-Facing Footer across all views */}
          <Footer onNavigate={handleTabChange} />

          {/* Modals */}
          <ApplyModal
            opportunity={applyModalOpp}
            profile={profile}
            isAlreadyTracked={applyModalOpp ? trackedOppIdSet.has(applyModalOpp.id) : false}
            onClose={() => setApplyModalOpp(null)}
            onTrackApplication={handleTrackApplication}
          />

          <MatchBreakdownModal
            opportunity={matchModalOpp}
            profile={profile}
            onClose={() => setMatchModalOpp(null)}
            onGoToProfile={() => handleTabChange('profile')}
          />
        </div>
      </RequireAuth>
    </AuthErrorBoundary>
  );
}

export default function App() {
  const [authResetEpoch, setAuthResetEpoch] = useState(0);

  return (
    <AuthErrorBoundary onReset={() => setAuthResetEpoch((epoch) => epoch + 1)}>
      <AuthProvider key={authResetEpoch}>
        <ToastProvider>
          <ScholarHubContent />
        </ToastProvider>
      </AuthProvider>
    </AuthErrorBoundary>
  );
}
