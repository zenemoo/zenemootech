import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Supabase Google OAuth Web Client ID (must match the Web Client ID configured in
 * Supabase Auth -> Google provider so `signInWithIdToken` verifies the JWT `aud` claim).
 */
const DEFAULT_GOOGLE_WEB_CLIENT_ID =
  '1032144750022-od39dsi9svq7dqb45ot9aauvnk292e8p.apps.googleusercontent.com';

interface GoogleNativeSignInOptions {
  serverClientId: string;
  filterByAuthorizedAccounts?: boolean;
  autoSelectEnabled?: boolean;
}

interface GoogleNativeSignInResponse {
  idToken: string;
  rawNonce: string;
  email?: string;
  displayName?: string;
  photoUrl?: string;
}

interface GoogleNativeAuthPluginInterface {
  signIn(options: GoogleNativeSignInOptions): Promise<GoogleNativeSignInResponse>;
  signOut(): Promise<void>;
}

const GoogleNativeAuth = registerPlugin<GoogleNativeAuthPluginInterface>('GoogleNativeAuth');

export type NativeGoogleAuthResult =
  | { status: 'success'; idToken: string; rawNonce: string; email?: string }
  | { status: 'cancelled' }
  | { status: 'fallback'; reason: string };

export function getGoogleWebClientId(): string {
  const envClientId = ((import.meta as any).env?.VITE_GOOGLE_WEB_CLIENT_ID || '').trim();
  return envClientId || DEFAULT_GOOGLE_WEB_CLIENT_ID;
}

/**
 * Returns true only inside an Android APK that includes the native GoogleNativeAuth plugin.
 * Older APKs without the native plugin return false and fall back safely to Custom Tab OAuth.
 */
export function isNativeGoogleAuthAvailable(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' &&
    Capacitor.isPluginAvailable('GoogleNativeAuth')
  );
}

/**
 * Launches Android's native Credential Manager Google account picker inside the app
 * (never opens Chrome / Custom Tabs) and returns a Google ID token + raw nonce for Supabase.
 */
export async function signInWithNativeGoogle(): Promise<NativeGoogleAuthResult> {
  if (!isNativeGoogleAuthAvailable()) {
    return { status: 'fallback', reason: 'Native Google Auth plugin unavailable in this build.' };
  }

  try {
    const res = await GoogleNativeAuth.signIn({
      serverClientId: getGoogleWebClientId(),
      filterByAuthorizedAccounts: false,
      autoSelectEnabled: false,
    });

    if (!res?.idToken) {
      return { status: 'fallback', reason: 'Google ID token missing from native response.' };
    }

    return {
      status: 'success',
      idToken: res.idToken,
      rawNonce: res.rawNonce,
      email: res.email,
    };
  } catch (err: any) {
    const code = String(err?.code || '').toUpperCase();
    const message = String(err?.message || '');
    const lower = message.toLowerCase();

    if (
      code === 'USER_CANCELLED' ||
      lower.includes('cancel') ||
      lower.includes('dismiss')
    ) {
      return { status: 'cancelled' };
    }

    if (
      code === 'UNSUPPORTED' ||
      code === 'UNIMPLEMENTED' ||
      code === 'NO_CREDENTIAL' ||
      lower.includes('not implemented') ||
      lower.includes('no credentials available')
    ) {
      return { status: 'fallback', reason: message || code || 'Native credential unavailable' };
    }

    throw err;
  }
}

/**
 * Clears native Android Credential Manager state on logout so the account chooser
 * appears cleanly on the next login.
 */
export async function signOutNativeGoogle(): Promise<void> {
  if (!isNativeGoogleAuthAvailable()) return;
  try {
    await GoogleNativeAuth.signOut();
  } catch {
    // Non-fatal cleanup
  }
}
