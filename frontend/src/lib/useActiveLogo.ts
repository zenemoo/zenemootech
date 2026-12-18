import { useState, useEffect } from 'react';
import { brandingApi } from '../services/api';

const LOGO_UPDATE_EVENT = 'zenemoo_logo_updated';
const LOGO_CACHE_KEY = 'zenemoo_active_logo_cache';
const DEFAULT_LOGO = '/assets/logo.png';

export const notifyLogoUpdated = () => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(LOGO_UPDATE_EVENT));
  }
};

export interface ActiveLogoData {
  id?: string;
  url?: string;
  secure_url?: string;
  publicId?: string;
  cloudinary_public_id?: string;
  altText?: string;
  title?: string;
  seo_filename?: string;
  original_filename?: string;
  format?: string;
  width?: number;
  height?: number;
  fileSize?: string;
  isActive?: boolean;
  isDefault?: boolean;
  isScheduled?: boolean;
  campaignName?: string;
  scheduleStartAt?: string;
  scheduleEndAt?: string;
  updated_at?: string;
}

const isCachedScheduleExpired = (parsed: any): boolean => {
  if (!parsed || !parsed.isScheduled || !parsed.scheduleEndAt) return false;
  const endMs = Date.parse(parsed.scheduleEndAt);
  return !Number.isNaN(endMs) && Date.now() > endMs;
};

const LOGO_CACHE_TTL_MS = 60 * 1000; // 60s shared in-memory deduplication across mounted components
let sharedInFlightPromise: Promise<{ url: string; data: ActiveLogoData | null }> | null = null;
let lastResolvedLogoAt = 0;

const readCachedLogo = (): { url: string; data: ActiveLogoData | null } => {
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem(LOGO_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        if (!isCachedScheduleExpired(parsed)) {
          const rawUrl = parsed?.secure_url || parsed?.url || parsed?.image_url;
          if (rawUrl) return { url: rawUrl, data: parsed };
        }
      }
    } catch (_) {}
  }
  return { url: DEFAULT_LOGO, data: null };
};

const fetchSharedActiveLogo = async (force = false): Promise<{ url: string; data: ActiveLogoData | null }> => {
  const now = Date.now();
  if (!force && lastResolvedLogoAt > 0 && now - lastResolvedLogoAt < LOGO_CACHE_TTL_MS) {
    return readCachedLogo();
  }
  if (!force && sharedInFlightPromise) {
    return sharedInFlightPromise;
  }

  const run = async () => {
    try {
      const res = await brandingApi.getActiveLogo();
      lastResolvedLogoAt = Date.now();
      if (res?.data?.success && res.data.data && res.data.data.isActive === true && !res.data.data.isDefault) {
        const item = res.data.data;
        const rawUrl = item.secure_url || item.url || item.cloudinary_secure_url || item.image_url;
        if (rawUrl) {
          if (typeof window !== 'undefined') {
            localStorage.setItem(LOGO_CACHE_KEY, JSON.stringify(item));
          }
          return { url: rawUrl, data: item };
        }
      }
      if (typeof window !== 'undefined') {
        localStorage.removeItem(LOGO_CACHE_KEY);
      }
      return { url: DEFAULT_LOGO, data: null };
    } catch (_) {
      return readCachedLogo();
    } finally {
      sharedInFlightPromise = null;
    }
  };

  sharedInFlightPromise = run();
  return sharedInFlightPromise;
};

export const useActiveLogo = () => {
  const [logoUrl, setLogoUrl] = useState<string>(() => readCachedLogo().url);
  const [logoData, setLogoData] = useState<ActiveLogoData | null>(() => readCachedLogo().data);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchLogo = async (force = false) => {
    const result = await fetchSharedActiveLogo(force);
    setLogoUrl(result.url);
    setLogoData(result.data);
    setIsLoading(false);
  };

  useEffect(() => {
    fetchLogo(false);

    const handleLogoUpdated = () => {
      lastResolvedLogoAt = 0;
      fetchLogo(true);
    };

    if (typeof window !== 'undefined') {
      window.addEventListener(LOGO_UPDATE_EVENT, handleLogoUpdated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener(LOGO_UPDATE_EVENT, handleLogoUpdated);
      }
    };
  }, []);

  return { logoUrl, logoData, isLoading, refetchLogo: () => fetchLogo(true) };
};

