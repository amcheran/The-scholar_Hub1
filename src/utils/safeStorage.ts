/**
 * Safe Browser Storage & Iframe-Resilient Utilities
 *
 * Cross-origin and sandboxed iframes (such as preview environments) may throw
 * `SecurityError` or `QuotaExceededError` when accessing `localStorage`,
 * `sessionStorage`, `document.cookie`, or `window.top`.
 * Every browser API access here is guarded with try/catch and falls back
 * seamlessly to an in-memory store.
 */

const memoryStore = new Map<string, string>();

export interface SafeStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function createSafeStorage(kind: 'localStorage' | 'sessionStorage'): SafeStorageAdapter {
  const getNativeStorage = (): Storage | null => {
    if (typeof window === 'undefined') return null;
    try {
      const storage = window[kind];
      if (!storage) return null;
      // Probe read/write capability because some iframes expose the property
      // on `window` and only throw `SecurityError` on access.
      const probeKey = '__scholarhub_storage_probe__';
      storage.setItem(probeKey, '1');
      storage.removeItem(probeKey);
      return storage;
    } catch {
      return null;
    }
  };

  return {
    getItem(key: string): string | null {
      try {
        const native = getNativeStorage();
        if (native) {
          return native.getItem(key);
        }
      } catch {
        // Fall through to in-memory store
      }
      return memoryStore.has(key) ? memoryStore.get(key)! : null;
    },

    setItem(key: string, value: string): void {
      memoryStore.set(key, value);
      try {
        const native = getNativeStorage();
        if (native) {
          native.setItem(key, value);
        }
      } catch {
        // In-memory store already updated; ignore iframe storage blocks
      }
    },

    removeItem(key: string): void {
      memoryStore.delete(key);
      try {
        const native = getNativeStorage();
        if (native) {
          native.removeItem(key);
        }
      } catch {
        // Ignore iframe storage blocks
      }
    },
  };
}

export const safeLocalStorage = createSafeStorage('localStorage');
export const safeSessionStorage = createSafeStorage('sessionStorage');

/**
 * Safely remove all local/memory storage keys matching any given prefix.
 */
export function safeRemoveItemsByPrefixes(prefixes: string[]): void {
  for (const key of Array.from(memoryStore.keys())) {
    if (prefixes.some((prefix) => key.startsWith(prefix))) {
      memoryStore.delete(key);
    }
  }

  if (typeof window === 'undefined') return;
  try {
    const native = window.localStorage;
    if (!native) return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < native.length; i++) {
      const k = native.key(i);
      if (k && prefixes.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    keysToRemove.forEach((k) => safeLocalStorage.removeItem(k));
  } catch {
    // Safe no-op inside restricted iframes where window.localStorage throws SecurityError
  }
}

/**
 * Storage adapter passed directly to `createClient(..., { auth: { storage } })`
 * so `@supabase/supabase-js` never throws `SecurityError` in sandboxed iframes.
 */
export const safeSupabaseStorage: SafeStorageAdapter = {
  getItem: (key: string) => safeLocalStorage.getItem(key),
  setItem: (key: string, value: string) => safeLocalStorage.setItem(key, value),
  removeItem: (key: string) => safeLocalStorage.removeItem(key),
};

export function safeGetCookie(name: string): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const cookies = document.cookie ? document.cookie.split('; ') : [];
    for (const entry of cookies) {
      const idx = entry.indexOf('=');
      if (idx === -1) continue;
      const key = decodeURIComponent(entry.slice(0, idx));
      if (key === name) {
        return decodeURIComponent(entry.slice(idx + 1));
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function safeSetCookie(name: string, value: string, maxAgeSeconds = 86400): void {
  if (typeof document === 'undefined') return;
  try {
    const isSecure = typeof window !== 'undefined' && window.location?.protocol === 'https:';
    const flags = isSecure ? '; SameSite=None; Secure' : '; SameSite=Lax';
    document.cookie = `${encodeURIComponent(name)}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}${flags}`;
  } catch {
    // Ignore cookie access errors inside restricted iframes
  }
}

export function safeRemoveCookie(name: string): void {
  if (typeof document === 'undefined') return;
  try {
    document.cookie = `${encodeURIComponent(name)}=; path=/; max-age=0`;
  } catch {
    // Ignore cookie access errors inside restricted iframes
  }
}

/**
 * Safe check for embedded iframe context without touching cross-origin `window.top.location`.
 */
export function isEmbeddedIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    // If accessing `window.top` throws SecurityError, we are in a cross-origin iframe
    return true;
  }
}

/**
 * Safe URL history update for sandboxed iframes (e.g., `about:srcdoc` or origin-restricted frames).
 */
export function safePushState(state: unknown, targetPath: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.location.pathname !== targetPath) {
      window.history.pushState(state, '', targetPath);
    }
  } catch {
    // Ignore SecurityError when history.pushState is restricted
  }
}

/**
 * Safe origin resolver for email redirect links.
 */
export function safeGetOrigin(): string | undefined {
  if (typeof window === 'undefined') return undefined;
  try {
    const origin = window.location?.origin;
    if (origin && origin !== 'null' && origin.startsWith('http')) {
      return origin;
    }
  } catch {
    // Ignore
  }
  return undefined;
}
