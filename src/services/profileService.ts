import { supabase } from '../lib/supabase';
import { UserProfile, EducationLevel, FinancialNeedLevel } from '../types';

export interface SupabaseProfileRow {
  id: string;
  email: string | null;
  full_name: string | null;
  gpa: number | null;
  major: string | null;
  education_level: string | null;
  updated_at: string | null;
}

export const DEFAULT_EMPTY_PROFILE: UserProfile = {
  userId: '',
  fullName: '',
  email: '',
  gpa: 0,
  major: '',
  educationLevel: 'Undergraduate',
  financialNeed: 'Moderate',
  isFirstGen: false,
  citizenship: '',
  targetCountry: '',
  isConfigured: false,
};

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const GUEST_PROFILE_STORAGE_KEY = 'scholarhub_guest_profile';
const USER_PREFS_STORAGE_PREFIX = 'scholarhub_user_prefs_';

function isValidUuid(value?: string | null): value is string {
  return Boolean(value && UUID_REGEX.test(value));
}

function getLocalPreferences(userId: string): Partial<UserProfile> {
  try {
    const raw = localStorage.getItem(`${USER_PREFS_STORAGE_PREFIX}${userId}`);
    if (raw) return JSON.parse(raw) as Partial<UserProfile>;
  } catch {
    // ignore storage errors
  }
  return {};
}

function saveLocalPreferences(userId: string, profile: UserProfile): void {
  try {
    localStorage.setItem(
      `${USER_PREFS_STORAGE_PREFIX}${userId}`,
      JSON.stringify({
        financialNeed: profile.financialNeed,
        isFirstGen: profile.isFirstGen,
        citizenship: profile.citizenship,
        targetCountry: profile.targetCountry,
      })
    );
  } catch {
    // ignore storage errors
  }
}

export function getGuestProfile(): UserProfile {
  try {
    const raw = localStorage.getItem(GUEST_PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserProfile>;
      return {
        ...DEFAULT_EMPTY_PROFILE,
        ...parsed,
        userId: 'guest_user',
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    ...DEFAULT_EMPTY_PROFILE,
    userId: 'guest_user',
    fullName: 'Guest Scholar',
  };
}

export function saveGuestProfile(profile: UserProfile): UserProfile {
  const saved: UserProfile = {
    ...profile,
    userId: 'guest_user',
    isConfigured: true,
  };
  try {
    localStorage.setItem(GUEST_PROFILE_STORAGE_KEY, JSON.stringify(saved));
  } catch {
    // ignore storage errors
  }
  return saved;
}

export class ProfileService {
  /**
   * Ensures a `public.profiles` row exists for an actively authenticated Supabase user.
   */
  static async ensureUserProfile(
    userId: string,
    email?: string,
    fullName?: string
  ): Promise<{ success: boolean; row?: SupabaseProfileRow; error?: string }> {
    if (!isValidUuid(userId)) {
      return { success: false, error: 'Invalid user ID for database profile.' };
    }

    const { data: sessionData } = await supabase.auth.getSession();
    const sessionUser = sessionData?.session?.user;
    if (!sessionUser || sessionUser.id !== userId) {
      return {
        success: false,
        error: 'Active Supabase session required before creating a profile.',
      };
    }

    const { data: existing, error: selectError } = await supabase
      .from('profiles')
      .select('id, email, full_name, gpa, major, education_level, updated_at')
      .eq('id', userId)
      .maybeSingle();

    if (selectError) {
      console.warn('Error checking existing Supabase profile:', selectError.message);
    }

    if (existing) {
      return { success: true, row: existing as SupabaseProfileRow };
    }

    const resolvedEmail = email || sessionUser.email || null;
    const resolvedName =
      fullName ||
      sessionUser.user_metadata?.full_name ||
      sessionUser.user_metadata?.name ||
      resolvedEmail?.split('@')[0] ||
      'Scholar';

    const initialRow: SupabaseProfileRow = {
      id: userId,
      email: resolvedEmail,
      full_name: resolvedName,
      gpa: 0,
      major: '',
      education_level: 'Undergraduate',
      updated_at: new Date().toISOString(),
    };

    const { data: upserted, error: upsertError } = await supabase
      .from('profiles')
      .upsert(initialRow, { onConflict: 'id' })
      .select('id, email, full_name, gpa, major, education_level, updated_at')
      .maybeSingle();

    if (upsertError) {
      console.error('Could not provision initial profile in Supabase:', upsertError.message);
      return { success: false, error: upsertError.message };
    }

    return { success: true, row: (upserted as SupabaseProfileRow) || initialRow };
  }

  /**
   * Fetches the user profile directly from the live Supabase `public.profiles` table.
   * If the authenticated user does not have a profile row yet, it provisions one safely.
   */
  static async fetchUserProfile(explicitUserId?: string): Promise<UserProfile | null> {
    try {
      // 1. Resolve active authenticated user session from Supabase Auth
      const { data: sessionData } = await supabase.auth.getSession();
      const sessionUser = sessionData?.session?.user || null;

      if (!sessionUser) {
        // Not authenticated in Supabase; return local guest profile only if explicitly guest
        if (explicitUserId && explicitUserId.startsWith('guest')) {
          return getGuestProfile();
        }
        return null;
      }

      const userId = sessionUser.id;
      if (!isValidUuid(userId)) {
        return null;
      }

      const authUserEmail = sessionUser.email || '';
      const meta = sessionUser.user_metadata || {};
      const authUserFullName =
        meta.full_name ||
        meta.name ||
        authUserEmail.split('@')[0] ||
        'Scholar';

      // 2. Fetch or provision profile row in `public.profiles`
      const ensureResult = await this.ensureUserProfile(userId, authUserEmail, authUserFullName);
      const row = ensureResult.row;
      const localPrefs = getLocalPreferences(userId);

      const financialNeed =
        (meta.financial_need as FinancialNeedLevel) ||
        localPrefs.financialNeed ||
        'Moderate';
      const isFirstGen =
        typeof meta.is_first_gen === 'boolean'
          ? meta.is_first_gen
          : Boolean(localPrefs.isFirstGen);
      const citizenship =
        (typeof meta.citizenship === 'string' ? meta.citizenship : '') ||
        localPrefs.citizenship ||
        '';
      const targetCountry =
        (typeof meta.target_country === 'string' ? meta.target_country : '') ||
        localPrefs.targetCountry ||
        '';

      const gpaVal = row?.gpa != null ? Number(row.gpa) : 0;
      const majorVal = row?.major || '';

      return {
        userId,
        fullName: row?.full_name || authUserFullName || 'Scholar',
        email: row?.email || authUserEmail,
        gpa: gpaVal,
        major: majorVal,
        educationLevel: (row?.education_level as EducationLevel) || 'Undergraduate',
        financialNeed,
        isFirstGen,
        citizenship,
        targetCountry,
        isConfigured: Boolean(
          (majorVal && majorVal.trim().length > 0) ||
            gpaVal > 0 ||
            (targetCountry && targetCountry.trim().length > 0)
        ),
      };
    } catch (err) {
      console.error('ProfileService.fetchUserProfile exception:', err);
      return null;
    }
  }

  /**
   * Saves or updates the user profile directly in the live Supabase `public.profiles` table.
   */
  static async saveUserProfile(
    profile: UserProfile
  ): Promise<{ success: boolean; data?: UserProfile; error?: string }> {
    try {
      // Resolve live authenticated session directly from Supabase Auth
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) {
        console.warn('Supabase session check warning:', sessionError.message);
      }

      const sessionUser = sessionData?.session?.user;
      if (!sessionUser || !isValidUuid(sessionUser.id)) {
        // Guest preview mode: persist locally without hitting Supabase `profiles` UUID/RLS rules
        if (profile.userId && profile.userId.startsWith('guest')) {
          const guestSaved = saveGuestProfile(profile);
          return {
            success: true,
            data: guestSaved,
            error:
              'Saved locally for Guest Preview. Create an account or sign in to save your profile to Supabase.',
          };
        }

        return {
          success: false,
          error:
            'No active Supabase session found. Please confirm your email or sign in before saving your profile.',
        };
      }

      const currentUserId = sessionUser.id;
      const now = new Date().toISOString();
      const payload: SupabaseProfileRow = {
        id: currentUserId,
        email: profile.email || sessionUser.email || null,
        full_name: profile.fullName || sessionUser.user_metadata?.full_name || null,
        gpa: typeof profile.gpa === 'number' ? profile.gpa : 0,
        major: profile.major || '',
        education_level: profile.educationLevel || 'Undergraduate',
        updated_at: now,
      };

      const { data, error } = await supabase
        .from('profiles')
        .upsert(payload, { onConflict: 'id' })
        .select('id, email, full_name, gpa, major, education_level, updated_at')
        .single();

      if (error) {
        console.error('Supabase profile upsert error:', error.message, error.code);
        const friendlyError =
          error.code === '42501'
            ? 'Database permission blocked profile creation (RLS). Please verify you are signed in and run supabase-rls-setup.sql in your Supabase SQL Editor.'
            : error.message;
        return { success: false, error: friendlyError };
      }

      // Also persist extended academic preferences in Supabase Auth user_metadata + local cache
      saveLocalPreferences(currentUserId, profile);
      try {
        await supabase.auth.updateUser({
          data: {
            full_name: payload.full_name,
            financial_need: profile.financialNeed || 'Moderate',
            is_first_gen: Boolean(profile.isFirstGen),
            citizenship: profile.citizenship || '',
            target_country: profile.targetCountry || '',
          },
        });
      } catch (metaErr) {
        console.warn('Could not sync extended preferences to auth metadata:', metaErr);
      }

      const updatedRow = data as SupabaseProfileRow;
      const updatedProfile: UserProfile = {
        userId: updatedRow.id,
        fullName: updatedRow.full_name || profile.fullName,
        email: updatedRow.email || profile.email,
        gpa: updatedRow.gpa != null ? Number(updatedRow.gpa) : profile.gpa,
        major: updatedRow.major || profile.major,
        educationLevel: (updatedRow.education_level as EducationLevel) || profile.educationLevel,
        financialNeed: profile.financialNeed || 'Moderate',
        isFirstGen: Boolean(profile.isFirstGen),
        citizenship: profile.citizenship || '',
        targetCountry: profile.targetCountry || '',
        isConfigured: true,
      };

      return { success: true, data: updatedProfile };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Failed to save profile';
      console.error('ProfileService.saveUserProfile exception:', message);
      return { success: false, error: message };
    }
  }
}
