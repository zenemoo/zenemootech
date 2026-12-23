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
  brandSlot?: 'logo' | 'wordmark';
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

export interface ResolvedBrandingResult {
  url: string;
  data: ActiveLogoData | null;
  wordmarkUrl: string | null;
  wordmarkData: ActiveLogoData | null;
}

const isCachedScheduleExpired = (parsed: any): boolean => {
  if (!parsed || !parsed.isScheduled || !parsed.scheduleEndAt) return false;
  const endMs = Date.parse(parsed.scheduleEndAt);
  return !Number.isNaN(endMs) && Date.now() > endMs;
};

const extractValidAsset = (rawItem: any): ActiveLogoData | null => {
  if (!rawItem || rawItem.isActive !== true || rawItem.isDefault) return null;
  if (isCachedScheduleExpired(rawItem)) return null;
  const rawUrl = rawItem.secure_url || rawItem.url || rawItem.cloudinary_secure_url || rawItem.image_url;
  if (!rawUrl) return null;
  return { ...rawItem, secure_url: rawUrl, url: rawUrl };
};

const LOGO_CACHE_TTL_MS = 60 * 1000; // 60s shared in-memory deduplication across mounted components
let sharedInFlightPromise: Promise<ResolvedBrandingResult> | null = null;
let lastResolvedLogoAt = 0;

const readCachedLogo = (): ResolvedBrandingResult => {
  if (typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem(LOGO_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached);
        // Support both unified cache { logo, wordmark } and legacy single-object cache
        const logoCandidate = parsed?.logo !== undefined ? parsed.logo : parsed;
        const wordmarkCandidate = parsed?.wordmark || null;

        const validLogo = extractValidAsset(logoCandidate);
        const validWordmark = extractValidAsset(wordmarkCandidate);

        return {
          url: validLogo?.secure_url || DEFAULT_LOGO,
          data: validLogo,
          wordmarkUrl: validWordmark?.secure_url || null,
          wordmarkData: validWordmark,
        };
      }
    } catch (_) {}
  }
  return { url: DEFAULT_LOGO, data: null, wordmarkUrl: null, wordmarkData: null };
};

const fetchSharedActiveLogo = async (force = false): Promise<ResolvedBrandingResult> => {
  const now = Date.now();
  if (!force && lastResolvedLogoAt > 0 && now - lastResolvedLogoAt < LOGO_CACHE_TTL_MS) {
    return readCachedLogo();
  }
  if (!force && sharedInFlightPromise) {
    return sharedInFlightPromise;
  }

  const run = async (): Promise<ResolvedBrandingResult> => {
    try {
      const res = await brandingApi.getActiveLogo();
      lastResolvedLogoAt = Date.now();

      if (res?.data?.success) {
        const validLogo = extractValidAsset(res.data.data);
        const validWordmark = extractValidAsset(res.data.wordmark);

        if (typeof window !== 'undefined') {
          if (validLogo || validWordmark) {
            localStorage.setItem(
              LOGO_CACHE_KEY,
              JSON.stringify({ logo: validLogo, wordmark: validWordmark })
            );
          } else {
            localStorage.removeItem(LOGO_CACHE_KEY);
          }
        }

        return {
          url: validLogo?.secure_url || DEFAULT_LOGO,
          data: validLogo,
          wordmarkUrl: validWordmark?.secure_url || null,
          wordmarkData: validWordmark,
        };
      }

      return readCachedLogo();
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
  const [branding, setBranding] = useState<ResolvedBrandingResult>(() => readCachedLogo());
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const fetchLogo = async (force = false) => {
    const result = await fetchSharedActiveLogo(force);
    setBranding(result);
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

  return {
    logoUrl: branding.url,
    logoData: branding.data,
    wordmarkUrl: branding.wordmarkUrl,
    wordmarkData: branding.wordmarkData,
    isLoading,
    refetchLogo: () => fetchLogo(true),
  };
};
