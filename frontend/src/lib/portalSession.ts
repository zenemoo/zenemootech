export const ADMIN_TOKEN_KEY = 'zenemoo_jwt_token';
export const ADMIN_EXPIRY_KEY = 'zenemoo_jwt_expiry';
export const PORTAL_TOKEN_KEY = 'zenemoo_portal_jwt_token';
export const PORTAL_EXPIRY_KEY = 'zenemoo_portal_jwt_expiry';
export const PORTAL_USER_KEY = 'zenemoo_portal_user';

const decodeJwtPayload = (token: string): Record<string, any> | null => {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(
      atob(b64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(json);
  } catch {
    return null;
  }
};

/** Returns true when current browser route is a Team or HR portal route (never Admin Portal) */
export const isPortalTabRoute = (): boolean => {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.toLowerCase().replace(/\/$/, '') || '/';
  const hash = window.location.hash.toLowerCase();
  return (
    path === '/team-login' ||
    path === '/team/dashboard' ||
    path === '/team-portal' ||
    path === '/team-app' ||
    path === '/hr-login' ||
    path === '/hr/dashboard' ||
    path === '/app/android/team' ||
    hash.includes('team-login') ||
    hash.includes('team/dashboard') ||
    hash.includes('team-dashboard') ||
    hash.includes('team-portal') ||
    hash.includes('hr-login') ||
    hash.includes('hr/dashboard') ||
    hash.includes('hr-dashboard') ||
    hash.includes('app/android/team')
  );
};

/** Read active Team/HR portal token without colliding with Admin JWT */
export const getPortalSessionToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  const portalToken = localStorage.getItem(PORTAL_TOKEN_KEY);
  const portalExpiry = localStorage.getItem(PORTAL_EXPIRY_KEY);
  if (portalToken) {
    const notExpired = !portalExpiry || parseInt(portalExpiry, 10) > Date.now();
    if (notExpired) return portalToken;
  }

  // Backward-compatible transition: only use legacy key if it carries team_member_id
  const legacyToken = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (legacyToken) {
    const payload = decodeJwtPayload(legacyToken);
    if (payload?.team_member_id) {
      const legacyExpiry = localStorage.getItem(ADMIN_EXPIRY_KEY);
      const notExpired = !legacyExpiry || parseInt(legacyExpiry, 10) > Date.now();
      if (notExpired) return legacyToken;
    }
  }
  return null;
};

/** Read Admin JWT without picking up any Team/HR portal token */
export const getAdminSessionToken = (): string | null => {
  if (typeof window === 'undefined') return null;
  return localStorage.getItem(ADMIN_TOKEN_KEY);
};

/** Return the right JWT for the current browser route */
export const getContextAwareAuthToken = (): string | null => {
  if (isPortalTabRoute()) {
    return getPortalSessionToken();
  }
  return getAdminSessionToken();
};

export const savePortalSession = (token: string, user: any, durationMs = 30 * 60 * 1000) => {
  if (typeof window === 'undefined') return;
  localStorage.setItem(PORTAL_TOKEN_KEY, token);
  localStorage.setItem(PORTAL_EXPIRY_KEY, String(Date.now() + durationMs));
  if (user !== undefined) {
    localStorage.setItem(PORTAL_USER_KEY, JSON.stringify(user));
  }
};

export const clearPortalSession = () => {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(PORTAL_TOKEN_KEY);
  localStorage.removeItem(PORTAL_EXPIRY_KEY);
  localStorage.removeItem(PORTAL_USER_KEY);
  // Also clean legacy key ONLY if it holds a team_member token (never log out Admin!)
  const legacy = localStorage.getItem(ADMIN_TOKEN_KEY);
  if (legacy) {
    const payload = decodeJwtPayload(legacy);
    if (payload?.team_member_id) {
      localStorage.removeItem(ADMIN_TOKEN_KEY);
      localStorage.removeItem(ADMIN_EXPIRY_KEY);
    }
  }
};
