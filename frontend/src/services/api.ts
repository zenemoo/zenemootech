import axios from 'axios';
import {
  ADMIN_TOKEN_KEY,
  PORTAL_TOKEN_KEY,
  getContextAwareAuthToken,
  isPortalTabRoute,
  clearPortalSession,
} from '../lib/portalSession';

let rawApiUrl = (import.meta as any).env?.VITE_API_URL || 'https://zenemootech-api.onrender.com/api';

// On localhost, default to local backend if running
if (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')) {
  rawApiUrl = 'http://localhost:5000/api';
}

rawApiUrl = rawApiUrl.replace(/\/+$/, '');
if (!rawApiUrl.endsWith('/api')) {
  rawApiUrl = `${rawApiUrl}/api`;
}

export const api = axios.create({
  baseURL: rawApiUrl,
  headers: {
    'Content-Type': 'application/json',
  },
  timeout: 30000, // 30-second default timeout
});

// In-flight GET request deduplication cache to prevent duplicate concurrent network calls
const inFlightGetRequests = new Map<string, Promise<any>>();

export const deduplicatedGet = <T = any>(url: string, config?: any): Promise<T> => {
  const key = `${url}::${JSON.stringify(config?.params || {})}`;
  if (inFlightGetRequests.has(key)) {
    return inFlightGetRequests.get(key)!;
  }
  const promise = api.get<T>(url, config)
    .finally(() => {
      // Clear from in-flight cache shortly after resolution
      setTimeout(() => {
        inFlightGetRequests.delete(key);
      }, 500);
    });
  inFlightGetRequests.set(key, promise);
  return promise as unknown as Promise<T>;
};

export const clearInFlightGetCache = () => {
  inFlightGetRequests.clear();
};

// Initialize default authorization header from storage if session exists on startup
if (typeof window !== 'undefined') {
  const initialToken = getContextAwareAuthToken();
  if (initialToken) {
    api.defaults.headers.common['Authorization'] = `Bearer ${initialToken}`;
  }
}

// Request interceptor for context-aware JWT authentication header (Admin vs Team/HR isolated)
api.interceptors.request.use((config) => {
  const token = typeof window !== 'undefined' ? getContextAwareAuthToken() : null;
  if (token) {
    const bearer = `Bearer ${token}`;
    if (config.headers && typeof config.headers.set === 'function') {
      config.headers.set('Authorization', bearer);
    }
    if (config.headers) {
      config.headers['Authorization'] = bearer;
      config.headers.Authorization = bearer;
    }
  } else {
    if (config.headers && typeof config.headers.delete === 'function') {
      config.headers.delete('Authorization');
    }
    if (config.headers) {
      delete config.headers['Authorization'];
      delete config.headers.Authorization;
    }
  }
  return config;
});

// Response interceptor to handle renewed claims and broadcast automatic logouts
api.interceptors.response.use(
  (response) => {
    const newToken = response.headers['x-new-token'] || response.headers['X-New-Token'];
    if (newToken && typeof window !== 'undefined') {
      const targetKey = isPortalTabRoute() ? PORTAL_TOKEN_KEY : ADMIN_TOKEN_KEY;
      localStorage.setItem(targetKey, newToken);
      api.defaults.headers.common['Authorization'] = `Bearer ${newToken}`;
    }
    return response;
  },
  (error) => {
    if (error.response && error.response.status === 401 && typeof window !== 'undefined') {
      const reqUrl = error.config?.url || '';
      const onPortalRoute = isPortalTabRoute();
      const currentToken = getContextAwareAuthToken();
      const authHeader = error.config?.headers?.get
        ? error.config.headers.get('Authorization')
        : (error.config?.headers?.Authorization || error.config?.headers?.authorization);

      const isAuthSessionRequest =
        currentToken &&
        authHeader &&
        String(authHeader).includes(currentToken) &&
        (reqUrl.includes('/auth/profile') || reqUrl.includes('/auth/me'));

      if (isAuthSessionRequest) {
        if (onPortalRoute || reqUrl.includes('/auth/me')) {
          clearPortalSession();
        } else {
          console.warn('🔑 401 Unauthorized Admin response received. Session invalidated.');
          localStorage.removeItem('zenemoo_jwt_token');
          localStorage.removeItem('zenemoo_jwt_expiry');
          localStorage.removeItem('zenemoo_session_start');
          delete api.defaults.headers.common['Authorization'];

          // Broadcast session expiration across all open Admin tabs
          try {
            if ('BroadcastChannel' in window) {
              const channel = new BroadcastChannel('zenemoo_admin_session');
              channel.postMessage({ type: 'ADMIN_SESSION_EXPIRED', reason: 'unauthorized_401' });
              channel.close();
            }
          } catch (_) { }
        }
      }
    }
    return Promise.reject(error);
  }
);

export const authApi = {
  login: (passcode: string, email?: string) => api.post('/auth/login', { passcode, email }),
  googleAdminLogin: (supabaseToken: string) => api.post('/auth/google-admin-login', { supabaseToken }),
  logout: () => api.post('/auth/logout'),
  getProfile: () => api.get('/auth/profile'),
  getAuditLogs: () => deduplicatedGet('/auth/audit-logs'),

  checkEmail: async (email: string) => {
    const cleanEmail = email.trim().toLowerCase();
    return await api.post('/auth/check-email', { email: cleanEmail });
  },

  forgotPassword: async (email: string, channel: 'telegram' | 'email' = 'telegram') => {
    const cleanEmail = email.trim().toLowerCase();
    return await api.post('/auth/forgot-password', { email: cleanEmail, channel });
  },

  verifyOtp: async (email: string, otp: string) => {
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();
    return await api.post('/auth/verify-otp', { email: cleanEmail, otp: cleanOtp });
  },

  resetPassword: async (email: string, otp: string, newPassword: string) => {
    const cleanEmail = email.trim().toLowerCase();
    return await api.post('/auth/reset-password', { email: cleanEmail, otp, newPassword });
  },
};


// Team APIs
export const teamApi = {
  getAll: () => api.get('/team'),
  create: (data: any) => api.post('/team', data, { timeout: 30000 }),
  reorder: (id: string, newPosition: number) => api.put('/team/reorder', { id, newPosition }, { timeout: 30000 }),
  generateSummary: (id: string) => api.post(`/team/${id}/generate-summary`, {}, { timeout: 30000 }),
  update: (id: string, data: any) => api.put(`/team/${id}`, data, { timeout: 30000 }),
  delete: (id: string) => api.delete(`/team/${id}`),
};

// Services APIs
export const serviceApi = {
  getAll: () => api.get('/services'),
  create: (data: any) => api.post('/services', data),
  update: (id: string, data: any) => api.put(`/services/${id}`, data),
  delete: (id: string) => api.delete(`/services/${id}`),
};

// Partner Companies APIs
export const partnerApi = {
  getAll: () => api.get('/partners'),
  create: (data: any) => api.post('/partners', data),
  reorder: (id: string, newPosition: number) => api.put('/partners/reorder', { id, newPosition }),
  update: (id: string, data: any) => api.put(`/partners/${id}`, data),
  delete: (id: string) => api.delete(`/partners/${id}`),
};

// Program Opportunities APIs
export const opportunityApi = {
  getAll: () => deduplicatedGet('/opportunities'),
  getAllAdmin: (params?: { page?: number; pageSize?: number; limit?: number; search?: string; status?: string }) =>
    api.get('/opportunities/admin/all', params ? { params } : undefined),
  getAssigned: (params?: { page?: number; pageSize?: number; limit?: number; search?: string; status?: string }) =>
    api.get('/opportunities/assigned', params ? { params } : undefined),
  getAssignments: (id: string) => api.get(`/opportunities/${id}/assignments`),
  updateAssignments: (id: string, userAccountIds: string[]) =>
    api.put(`/opportunities/${id}/assignments`, { user_account_ids: userAccountIds }),
  getByIdAdmin: (id: string) => api.get(`/opportunities/admin/${id}`),
  getWorkGuide: (id: string) => deduplicatedGet(`/opportunities/${encodeURIComponent(id)}/guide`),
  create: (data: any) => api.post('/opportunities', data),
  reorder: (id: string, newPosition: number) => api.put(`/opportunities/${id}/reorder`, { newPosition }),
  update: (id: string, data: any) => api.put(`/opportunities/${id}`, data),
  delete: (id: string) => api.delete(`/opportunities/${id}`),
};

// Candidate Opportunity Applications APIs
export interface OpportunityApplicationQueryParams {
  opportunity_id?: string;
  page?: number;
  pageSize?: number;
  limit?: number;
  search?: string;
  status?: string;
  include_answers?: boolean | string;
}

export const opportunityApplicationApi = {
  getAll: (params?: string | OpportunityApplicationQueryParams) => {
    const queryParams: Record<string, any> = {};
    if (typeof params === 'string') {
      if (params) queryParams.opportunity_id = params;
    } else if (params && typeof params === 'object') {
      if (params.opportunity_id !== undefined && params.opportunity_id !== null) queryParams.opportunity_id = params.opportunity_id;
      if (params.page !== undefined && params.page !== null) queryParams.page = params.page;
      if (params.pageSize !== undefined && params.pageSize !== null) queryParams.pageSize = params.pageSize;
      if (params.limit !== undefined && params.limit !== null) queryParams.limit = params.limit;
      if (params.search !== undefined && params.search !== null && params.search !== '') queryParams.search = params.search;
      if (params.status !== undefined && params.status !== null && params.status !== '') queryParams.status = params.status;
      if (params.include_answers !== undefined && params.include_answers !== null) {
        queryParams.include_answers = String(params.include_answers);
      }
    }
    return api.get('/opportunity-applications', { params: queryParams });
  },
  getById: (id: string) => api.get(`/opportunity-applications/${id}`),
  checkDuplicate: (opportunity_id: string, email: string) =>
    api.get('/opportunity-applications/check-duplicate', { params: { opportunity_id, applicant_email: email, email } }),
  submit: (data: any) => api.post('/opportunity-applications', data),
  sendConfirmation: (data: any) => api.post('/opportunity-applications/send-confirmation', data),
  resendAcceptance: (id: string) => api.post(`/opportunity-applications/${id}/resend-acceptance`),
  update: (id: string, data: any) => api.put(`/opportunity-applications/${id}`, data),
  updateAnswers: (id: string, answers: Record<string, any>) =>
    api.patch(`/opportunity-applications/${id}/answers`, { answers }),
  delete: (id: string) => api.delete(`/opportunity-applications/${id}`),
  resyncSingle: (id: string) => api.post(`/opportunity-applications/${id}/resync`),
  resyncAll: (opportunityId: string) => api.post(`/opportunity-applications/opportunity/${opportunityId}/resync-all`, {}, { timeout: 120000 }),
};

// Customer & Candidate Reviews APIs
export const reviewApi = {
  getPublic: (params?: { page?: number; limit?: number }) => api.get('/reviews', { params }),
  submit: (data: any) => api.post('/reviews', data),
  getAllAdmin: () => api.get('/reviews/admin/all'),
  update: (id: string, data: any) => api.put(`/reviews/admin/${id}`, data),
  delete: (id: string) => api.delete(`/reviews/admin/${id}`),
  publishAllPending: () => api.post('/reviews/admin/publish-all-pending'),
  bulkPublish: (ids: string[]) => api.post('/reviews/admin/bulk-publish', { ids }),
  bulkDelete: (ids: string[]) => api.post('/reviews/admin/bulk-delete', { ids }),
};

// Authorized Admin Emails APIs
export const adminEmailApi = {
  getAll: () => api.get('/auth/authorized-emails'),
  upsert: (data: any) => api.post('/auth/authorized-emails', data),
  delete: (idOrEmail: string) => api.delete(`/auth/authorized-emails/${encodeURIComponent(idOrEmail)}`),
  sendWelcomeEmail: (data: {
    email: string;
    recipientEmail?: string;
    name?: string;
    role?: string;
    allowed_senders?: string;
    customNote?: string;
    previewOnly?: boolean;
  }) => api.post('/auth/authorized-emails/send-welcome', data),
};

// Contact APIs
export const contactApi = {
  getAll: () => deduplicatedGet('/contact'),
  submit: (data: any) => api.post('/contact', data),
  update: (id: string, data: any) => api.put(`/contact/${id}`, data),
  delete: (id: string) => api.delete(`/contact/${id}`),
};

// Newsletter Subscriber APIs
export const subscriberApi = {
  getAll: (params?: { page?: number; pageSize?: number; limit?: number; status?: string; search?: string }) =>
    deduplicatedGet('/subscribers', { params }),
  subscribe: (email: string | string[]) => api.post('/subscribers', { email }),
  subscribeBulk: (emails: string | string[]) => api.post('/subscribers/bulk', { emails }),
  unsubscribe: (email: string) => api.post('/subscribers/unsubscribe', { email }),
  update: (id: string, email: string) => api.put(`/subscribers/${id}`, { email }),
  delete: (id: string) => api.delete(`/subscribers/${id}`),
};

// Settings APIs
export const settingsApi = {
  get: () => api.get('/settings'),
  update: (data: any) => api.put('/settings', data),
};

// Site Branding & Brand Logo Management APIs
export interface ScheduledLogoItem {
  id: string;
  brandSlot?: 'logo' | 'wordmark';
  title: string;
  campaignName?: string;
  url: string;
  secure_url: string;
  publicId?: string;
  cloudinary_public_id?: string;
  altText?: string;
  format?: string;
  width?: number;
  height?: number;
  fileSize?: string;
  isEnabled: boolean;
  isActive: boolean;
  isScheduled: boolean;
  scheduleStartAt: string;
  scheduleEndAt: string;
  priority?: number;
  status: 'live' | 'upcoming' | 'paused' | 'ended';
  created_at?: string;
  updated_at?: string;
}

export const brandingApi = {
  getActiveLogo: () => api.get('/branding/active'),
  uploadLogo: (formData: FormData) =>
    api.post('/branding/logo', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  saveLogoUrl: (payload: { url: string; altText?: string; title?: string }) =>
    api.post('/branding/logo', payload),
  deleteLogo: () => api.delete('/branding/logo'),
  uploadWordmark: (formData: FormData) =>
    api.post('/branding/wordmark', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  saveWordmarkUrl: (payload: { url: string; altText?: string; title?: string }) =>
    api.post('/branding/wordmark', payload),
  deleteWordmark: () => api.delete('/branding/wordmark'),
  getSchedules: () =>
    api.get<{
      success: boolean;
      nowIso: string;
      activeLogo: any;
      baseLogo: any;
      activeWordmark?: any;
      baseWordmark?: any;
      defaultFallback: any;
      schedules: ScheduledLogoItem[];
      wordmarkSchedules?: ScheduledLogoItem[];
    }>('/branding/schedules'),
  createSchedule: (formData: FormData) =>
    api.post('/branding/schedules', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  createScheduleUrl: (payload: {
    slot?: 'logo' | 'wordmark';
    url: string;
    title: string;
    altText?: string;
    startAt: string;
    endAt: string;
    isEnabled?: boolean;
  }) => api.post('/branding/schedules', payload),
  updateSchedule: (
    id: string,
    payload: {
      title?: string;
      altText?: string;
      startAt?: string;
      endAt?: string;
      isEnabled?: boolean;
    }
  ) => api.patch(`/branding/schedules/${encodeURIComponent(id)}`, payload),
  deleteSchedule: (id: string) =>
    api.delete(`/branding/schedules/${encodeURIComponent(id)}`),
};

export interface GalleryImageItem {
  id: string;
  title: string;
  slug?: string;
  category: string;
  image_url: string;
  cdn_url: string;
  cloudinary_public_id?: string;
  alt_text?: string;
  caption?: string;
  tags?: string[];
  aspect_ratio?: string;
  width?: number;
  height?: number;
  file_size_formatted?: string;
  status: 'active' | 'draft' | 'archived';
  created_at?: string;
  updated_at?: string;
}

export const galleryApi = {
  getAll: (params?: { category?: string; search?: string; status?: string }) =>
    api.get<{ success: boolean; count: number; data: GalleryImageItem[] }>('/gallery', { params }),
  create: (data: FormData | Partial<GalleryImageItem>) => {
    if (data instanceof FormData) {
      return api.post<{ success: boolean; message: string; data: GalleryImageItem }>('/gallery', data, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
    }
    return api.post<{ success: boolean; message: string; data: GalleryImageItem }>('/gallery', data);
  },
  delete: (id: string) => api.delete<{ success: boolean; message: string }>(`/gallery/${id}`),
  generateSeo: (data: { title: string; category?: string }) =>
    api.post<{ success: boolean; message?: string; data: { caption: string; altText: string; tags: string[]; model?: string } }>('/gallery/generate-seo', data),
};

export interface CompanyPortfolioItem {
  id?: string;
  title: string;
  filename: string;
  original_filename: string;
  file_size_bytes: number;
  file_size_formatted: string;
  public_url: string;
  storage_public_id?: string;
  storage_provider?: string;
  version?: string;
  is_published: boolean;
  page_count?: number;
  uploaded_by?: string;
  created_at?: string;
  updated_at?: string;
}

// Cloudflare R2 & D1 Portfolio API Worker URL Resolver
const getPortfolioApiBaseUrl = (): string => {
  const envUrl = (import.meta as any).env?.VITE_PORTFOLIO_API_URL;
  if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
    return envUrl.replace(/\/+$/, '');
  }
  return 'https://zenemoo-portfolio-api.zenemootech.workers.dev';
};

const getPortfolioAuthHeaders = () => {
  const token = typeof window !== 'undefined' ? getContextAwareAuthToken() : null;
  return token ? { Authorization: `Bearer ${token}` } : {};
};

// Zenemoo Official Company Portfolio Management APIs (Cloudflare Worker direct + Express Fallback)
export const portfolioApi = {
  getPublicPortfolio: async () => {
    try {
      const workerUrl = getPortfolioApiBaseUrl();
      const res = await axios.get(`${workerUrl}/api/portfolio`, { timeout: 8000 });
      if (res.data) return res;
    } catch (_) { }
    return deduplicatedGet('/portfolio');
  },

  getAdminPortfolio: async () => {
    try {
      const workerUrl = getPortfolioApiBaseUrl();
      const res = await axios.get(`${workerUrl}/api/portfolio/admin`, {
        headers: {
          ...getPortfolioAuthHeaders(),
        },
        timeout: 8000,
      });
      if (res.data) return res;
    } catch (_) { }
    return api.get('/portfolio/admin');
  },

  uploadPortfolio: async (formData: FormData) => {
    try {
      const workerUrl = getPortfolioApiBaseUrl();
      const res = await axios.post(`${workerUrl}/api/portfolio/upload`, formData, {
        headers: {
          'Content-Type': 'multipart/form-data',
          ...getPortfolioAuthHeaders(),
        },
        timeout: 60000,
      });
      if (res.data) return res;
    } catch (_) { }
    return api.post('/portfolio/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: 60000,
    });
  },

  toggleStatus: async (isPublished: boolean) => {
    try {
      const workerUrl = getPortfolioApiBaseUrl();
      const res = await axios.patch(
        `${workerUrl}/api/portfolio/status`,
        { is_published: isPublished },
        {
          headers: {
            'Content-Type': 'application/json',
            ...getPortfolioAuthHeaders(),
          },
          timeout: 8000,
        }
      );
      if (res.data) return res;
    } catch (_) { }
    return api.patch('/portfolio/status', { is_published: isPublished });
  },

  deletePortfolio: async () => {
    try {
      const workerUrl = getPortfolioApiBaseUrl();
      const res = await axios.delete(`${workerUrl}/api/portfolio`, {
        headers: {
          ...getPortfolioAuthHeaders(),
        },
        timeout: 8000,
      });
      if (res.data) return res;
    } catch (_) { }
    return api.delete('/portfolio');
  },
};


// Cloudinary + Supabase Media APIs
export const mediaApi = {
  getAll: () => api.get('/media'),
  upload: (formData: FormData) =>
    api.post('/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  update: (id: string, formData: FormData) =>
    api.put(`/media/${id}`, formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  delete: (id: string) => api.delete(`/media/${encodeURIComponent(id)}`),
};

export const uploadApi = mediaApi;

// Zenemoo AI Assistant APIs
export const aiApi = {
  chat: (
    messages: { role: string; content: string }[],
    language: 'en' | 'hi' | 'or' = 'en',
    lengthPreference: 'auto' | 'short' | 'normal' | 'detailed' = 'auto'
  ) => api.post('/ai/chat', { messages, language, lengthPreference }),
  getAnalytics: () => api.get('/ai/analytics'),
};

// Zenemoo Private Admin & HR AI Communication Assistant APIs
export const adminHrAiApi = {
  generate: (data: {
    category?: string;
    recipientType?: string;
    purpose?: string;
    userPrompt: string;
    tone?: string;
    length?: string;
    language?: string;
    signature?: any;
  }) => api.post('/admin-hr-ai/generate', data),
  modify: (data: {
    existingMessage: string;
    action: string;
  }) => api.post('/admin-hr-ai/modify', data),
  generateSeo: (data: { title: string; category?: string }) =>
    api.post<{ success: boolean; message?: string; data: { caption: string; altText: string; tags: string[]; model?: string } }>('/admin-hr-ai/generate-seo', data),
};

// Zenemoo Brevo Email Engine APIs
export const emailApi = {
  send: (data: any) => api.post('/email/send', data, { timeout: 90000 }),
  getHistory: (
    params?: {
      page?: number;
      pageSize?: number;
      limit?: number;
      status?: string;
      search?: string;
      dateRange?: string;
      startDate?: string;
      endDate?: string;
    },
    signal?: AbortSignal
  ) => api.get('/email/history', { params, signal, timeout: 15000 }),
  getHistoryById: (id: string, signal?: AbortSignal) =>
    api.get(`/email/history/${encodeURIComponent(id)}`, { signal, timeout: 15000 }),
  deleteHistory: (id: string) => api.delete(`/email/history/${encodeURIComponent(id)}`),
  getDrafts: () => api.get('/email/drafts', { timeout: 15000 }),
  saveDraft: (data: any) => api.post('/email/drafts', data, { timeout: 15000 }),
  deleteDraft: (id: string) => api.delete(`/email/drafts/${encodeURIComponent(id)}`),
  getAttachmentUrl: (messageId: string, attachmentId: string) =>
    api.get(`/email/history/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/url`),
  getAttachmentDownloadUrl: (messageId: string, attachmentId: string, preview = false) => {
    const baseUrl = api.defaults.baseURL || '/api';
    return `${baseUrl}/email/history/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}${preview ? '?preview=1' : ''}`;
  },
  downloadAttachmentBlob: async (
    messageId: string,
    attachmentId: string,
    preview = false,
    signal?: AbortSignal
  ): Promise<{ blob: Blob; filename: string; contentType: string }> => {
    const res = await api.get(
      `/email/history/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {
        params: preview ? { preview: '1' } : undefined,
        responseType: 'blob',
        signal,
        timeout: 45000,
      }
    );

    let filename = attachmentId;
    const dispositionHeader = res.headers ? (res.headers['content-disposition'] as string | undefined) : undefined;
    const disposition = typeof dispositionHeader === 'string' ? dispositionHeader : '';
    if (disposition && disposition.includes('filename=')) {
      const match = disposition.match(/filename\*?=['"]?(?:UTF-8'')?([^'";\r\n]+)['"]?/i);
      if (match && match[1]) {
        filename = decodeURIComponent(match[1].trim());
      }
    }
    const contentTypeHeader = res.headers ? (res.headers['content-type'] as string | undefined) : undefined;
    const contentType = typeof contentTypeHeader === 'string' ? contentTypeHeader : 'application/octet-stream';

    const rawData = res.data;
    let blob: Blob;
    if (rawData instanceof Blob) {
      if (rawData.type && rawData.type !== 'application/octet-stream') {
        blob = rawData;
      } else {
        blob = new Blob([rawData], { type: contentType });
      }
    } else {
      blob = new Blob([rawData], { type: contentType });
    }

    return {
      blob,
      filename,
      contentType,
    };
  },
};

// Zenemoo Support Portal APIs
export const supportApi = {
  createTicket: (data: { category: string; subject: string; message: string; user_email?: string; user_name?: string }) =>
    api.post('/support/ticket', data),
  getTickets: (params?: { page?: number; pageSize?: number; limit?: number; status?: string; category?: string; search?: string }) =>
    deduplicatedGet('/support/tickets', params ? { params } : undefined),
  updateStatus: (id: string, status: string) => api.put(`/support/ticket/${encodeURIComponent(id)}/status`, { status }),
  getContributions: (refresh?: boolean) =>
    deduplicatedGet('/support/contributions', refresh ? { params: { refresh: 'true' } } : undefined),
  createPayment: (data: {
    amount: number;
    currency?: string;
    purpose?: string;
    customer_name?: string;
    customer_email?: string;
    customer_phone?: string;
    return_url?: string;
    link_id?: string;
    source?: string;
  }) => api.post('/support/create-payment', data),
  verifyPayment: (orderId: string) =>
    api.get(`/support/verify-payment/${encodeURIComponent(orderId)}`),
  getMyContributions: (email?: string, refresh?: boolean) =>
    deduplicatedGet('/support/support-payments/me', {
      params: {
        ...(email ? { email } : {}),
        ...(refresh ? { refresh: 'true', _t: Date.now() } : {}),
      },
      headers: {
        ...(email ? { 'x-user-email': email } : {}),
      },
    }),
  getMemberReceipt: (orderId: string, email?: string) =>
    api.get(`/support/support-payments/${encodeURIComponent(orderId)}/receipt`, {
      params: email ? { email } : undefined,
      headers: email ? { 'x-user-email': email } : undefined,
    }),
};

// Cashfree Payment Links APIs
export const paymentLinksApi = {
  createLink: (data: {
    amount: number;
    purpose: string;
    customer_phone?: string;
    customer_email?: string;
    customer_name?: string;
    expiry_days?: number;
    return_url?: string;
    send_sms?: boolean;
    send_email?: boolean;
  }) => api.post('/support/payment-links', data),
  getLinks: (refresh: boolean = false) =>
    deduplicatedGet('/support/payment-links', { params: refresh ? { refresh: 'true' } : undefined }),
  getPublicLink: (linkId: string) =>
    deduplicatedGet(`/support/public-link/${encodeURIComponent(linkId)}`),
  cancelLink: (linkId: string) => api.post(`/support/payment-links/${encodeURIComponent(linkId)}/cancel`),
  sendLinkEmail: (linkId: string, data?: { recipient_email?: string; recipient_name?: string }) =>
    api.post(`/support/payment-links/${encodeURIComponent(linkId)}/send-email`, data),
};

// Data Export System APIs
export const exportApi = {
  exportData: (payload: {
    section: string;
    format: 'csv' | 'xlsx' | 'pdf';
    columns?: string[];
    columnDefs?: any[];
    data?: any[];
    scope?: 'all' | 'filtered';
  }) =>
    api.post('/admin/export', payload, {
      responseType: 'blob',
      timeout: 30000,
    }),
};

// Unified Portal Authentication APIs (Team Member, HR, Admin)
export const portalAuthApi = {
  portalLogin: (email: string, password: string, expectedRole?: string) =>
    api.post('/auth/portal-login', { email, password, expectedRole }),
  getMeProfile: () => api.get('/auth/me'),
  changePassword: (data: { currentPassword?: string; newPassword?: string } | string, newPass?: string) => {
    if (typeof data === 'object') {
      return api.post('/auth/change-password', data);
    }
    return api.post('/auth/change-password', { currentPassword: data, newPassword: newPass });
  },
};

// User Management & RBAC APIs (Admin Only)
export const userManagementApi = {
  searchRoster: (query: string) => api.get('/users/search-roster', { params: { q: query } }),
  grantAccess: (data: {
    team_member_id: string;
    role: string;
    password?: string;
    status?: string;
    email_access?: boolean;
    notification_access?: boolean;
    allowed_senders?: string;
  }) => api.post('/users/grant-access', data),
  getUsers: () => api.get('/users'),
  updateUser: (id: string, data: any) => api.put(`/users/${id}`, data),
  resetPassword: (id: string, newPassword?: string) => api.post(`/users/${id}/reset-password`, { newPassword }),
  sendCredentialsEmail: (
    id: string,
    data: {
      temporaryPassword?: string;
      recipientEmail?: string;
      customNote?: string;
      previewOnly?: boolean;
    }
  ) => api.post(`/users/${encodeURIComponent(id)}/send-credentials-email`, data),
  deleteAccess: (id: string) => api.delete(`/users/${id}`),
};

// Notification System APIs
export const notificationApi = {
  getVapidKey: () => api.get('/notifications/vapid-key'),
  getAppVersion: (params?: { platform?: string; app_type?: string }) => api.get('/notifications/app-version', { params }),
  checkSubscriptionStatus: (params: { installation_id: string; platform?: string; app_type?: string }) =>
    deduplicatedGet('/notifications/subscription-status', { params }),
  subscribe: (data: {
    platform: string;
    app_type?: string;
    installation_id: string;
    token?: string | null;
    subscription?: any;
    user_id?: string;
    user_role?: string;
    app_version?: string;
    permission_status?: string;
  }) => api.post('/notifications/subscribe', data),
  getAll: (params?: { installation_id?: string; days?: number; scope?: string }) => deduplicatedGet('/notifications', { params }),
  getAdminNotifications: (params?: {
    category?: string;
    type?: string;
    target_type?: string;
    dateRange?: string;
    search?: string;
    status?: string;
    page?: number;
    pageSize?: number;
    limit?: number;
    days?: number;
  }) => deduplicatedGet('/notifications/admin', { params }),
  markRead: (id: string, installation_id?: string) => api.put(`/notifications/${id}/read`, { installation_id }),
  markAllRead: (installation_id?: string) => api.put('/notifications/read-all', { installation_id }),
  deleteNotification: (id: string) => api.delete(`/notifications/${id}`),
  adminMarkRead: (id: string, isRead: boolean = true) => api.put(`/notifications/admin/${id}/read`, { isRead }),
  adminMarkAllRead: () => api.put('/notifications/admin/read-all'),
  deleteOlder: (retentionDays: 7 | 15 | 30) => api.post('/notifications/admin/delete-older', { retentionDays }),
  adminCreate: (data: {
    title: string;
    message: string;
    notification_type?: string;
    type?: string;
    target_type?: string;
    target_role?: string;
    target_user_id?: string;
    target_id?: string;
    url?: string;
    opportunity_id?: string;
  }) => api.post('/notifications/dispatch', data),
  adminDelete: (id: string) => api.delete(`/notifications/admin/${id}`),
};

// Email Inbox & Address Management APIs
export const emailInboxApi = {
  getEmails: (params?: {
    search?: string;
    mailbox?: string;
    category?: string;
    view?: 'all' | 'unread' | 'starred' | 'archived' | 'trash';
    sortBy?: 'newest' | 'oldest';
    order?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
    limit?: number;
    fromSender?: string;
    toRecipient?: string;
    subjectQuery?: string;
    dateRange?: string;
    hasAttachment?: string;
    starredFilter?: string;
    labelFilter?: string;
  }) => api.get('/emails/inbox', { params }),
  getSentEmails: (params?: {
    search?: string;
    mailbox?: string;
    category?: string;
    status?: string;
    view?: 'all' | 'unread' | 'starred' | 'archived' | 'trash';
    sortBy?: 'newest' | 'oldest';
    order?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
    limit?: number;
  }) => api.get('/emails/sent', { params }),
  sendEmail: async (payload: {
    mode?: 'reply' | 'replyAll' | 'forward' | 'new';
    originalEmailId?: string;
    from?: string;
    sender?: string;
    to?: string[] | string;
    recipients?: string[] | string;
    cc?: string[] | string;
    bcc?: string[] | string;
    subject: string;
    html: string;
    text?: string;
    attachments?: any[];
  }) => {
    const requestData = {
      ...payload,
      sender: payload.from || payload.sender || 'contact@zenemoo.in',
      from: payload.from || payload.sender || 'contact@zenemoo.in',
      recipients: payload.to || payload.recipients,
      to: payload.to || payload.recipients,
    };
    try {
      return await api.post('/emails/send', requestData, { timeout: 90000 });
    } catch (err: any) {
      if (err.response && (err.response.status === 404 || err.response.status === 405)) {
        return await api.post('/email/send', requestData, { timeout: 90000 });
      }
      throw err;
    }
  },
  getEmailById: (id: string) => api.get(`/emails/inbox/${encodeURIComponent(id)}`),
  updateEmailState: (
    id: string,
    data: {
      is_read?: boolean;
      is_starred?: boolean;
      is_archived?: boolean;
      is_trashed?: boolean;
      category?: string;
    }
  ) => api.patch(`/emails/inbox/${encodeURIComponent(id)}`, data),
  deleteEmail: (id: string) => api.delete(`/emails/inbox/${encodeURIComponent(id)}`),
  getAttachmentUrl: (messageId: string, attachmentId: string) =>
    api.get(`/emails/inbox/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}/url`),
  getAttachmentDownloadUrl: (messageId: string, attachmentId: string, preview = false) => {
    const baseUrl = api.defaults.baseURL || '/api';
    return `${baseUrl}/emails/inbox/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}${preview ? '?preview=1' : ''}`;
  },
  downloadAttachmentBlob: async (
    messageId: string,
    attachmentId: string,
    preview = false,
    signal?: AbortSignal
  ): Promise<{ blob: Blob; filename: string; contentType: string }> => {
    const res = await api.get(
      `/emails/inbox/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
      {
        params: preview ? { preview: '1' } : undefined,
        responseType: 'blob',
        signal,
        timeout: 45000,
      }
    );

    let filename = attachmentId;
    const dispositionHeader = res.headers ? (res.headers['content-disposition'] as string | undefined) : undefined;
    const disposition = typeof dispositionHeader === 'string' ? dispositionHeader : '';
    if (disposition && disposition.includes('filename=')) {
      const match = disposition.match(/filename\*?=['"]?(?:UTF-8'')?([^'";\r\n]+)['"]?/i);
      if (match && match[1]) {
        filename = decodeURIComponent(match[1].trim());
      }
    }
    const contentTypeHeader = res.headers ? (res.headers['content-type'] as string | undefined) : undefined;
    const contentType = typeof contentTypeHeader === 'string' ? contentTypeHeader : 'application/octet-stream';

    const rawData = res.data;
    let blob: Blob;
    if (rawData instanceof Blob) {
      if (rawData.type && rawData.type !== 'application/octet-stream') {
        blob = rawData;
      } else {
        blob = new Blob([rawData], { type: contentType });
      }
    } else {
      blob = new Blob([rawData], { type: contentType });
    }

    return {
      blob,
      filename,
      contentType,
    };
  },
  getEmailAddresses: () => api.get('/emails/addresses'),
  getStorageUsage: () => api.get('/emails/storage-usage'),
  addEmailAddress: (data: {
    display_name: string;
    email: string;
    description?: string;
    mailbox_type?: string;
  }) => api.post('/emails/addresses', data),
  deleteEmailAddress: (id: string) => api.delete(`/emails/addresses/${encodeURIComponent(id)}`),
  getContactsDirectory: () => api.get('/emails/directory'),
};

// Team Member & HR Self-Service Profile APIs
export const selfProfileApi = {
  updateProfile: (data: any) => api.put('/team/profile/me', data),
  uploadImage: (payload: string | { image_url: string; phone_number?: string; link_type?: string; notes?: string }) =>
    api.post('/team/profile/upload-image', typeof payload === 'string' ? { image_url: payload } : payload),
};

// Enterprise Secure Self-Service Private Profile System
export const privateProfileApi = {
  getPrivateProfile: () => api.get('/team/private-profile/me'),
  updatePrivateProfile: (data: any) => api.put('/team/private-profile/me', data),
};

// Admin Profile Updates Approval APIs
export const pendingProfileUpdatesApi = {
  getPending: () => api.get('/team/profile-updates/pending'),
  approve: (id: string) => api.post(`/team/profile-updates/${id}/approve`),
  reject: (id: string, notes?: string) => api.post(`/team/profile-updates/${id}/reject`, { admin_notes: notes }),
};

// Enterprise Team Directory API
export const directoryApi = {
  getMembers: () => deduplicatedGet('/directory/members'),
};

// Zenemoo AI Data Talent & Partner Registration API
export const talentRegistrationApi = {
  register: (data: any) => api.post('/talent-registration/register', data),
  getSupportedLanguages: () => api.get('/talent-registration/supported-languages'),
  getAdminRegistrations: (params?: any, signal?: AbortSignal) =>
    api.get('/talent-registration/admin/list', { params, signal }),
  getAdminRegistrationDetail: (id: string) => api.get(`/talent-registration/admin/detail/${id}`),
  updateAdminStatus: (id: string, data: { status?: string; internal_notes?: string; internal_scoring?: number; is_archived?: boolean }) =>
    api.patch(`/talent-registration/admin/status/${id}`, data),
  addAdminNote: (id: string, note: string) => api.post(`/talent-registration/admin/note/${id}`, { note }),
  exportAdminRegistrations: () =>
    api.get('/talent-registration/admin/export', { responseType: 'blob' }),
  deleteAdminRegistration: (id: string) =>
    api.delete(`/talent-registration/admin/delete/${id}`),

  // Supported Languages & Candidate Profile Editing
  adminGetSupportedLanguages: () => api.get('/talent-registration/admin/languages'),
  adminGetNetworkAnalytics: () => api.get('/talent-registration/admin/analytics'),
  adminAddSupportedLanguage: (data: { language: string; code?: string; status?: string }) =>
    api.post('/talent-registration/admin/languages', data),
  adminUpdateSupportedLanguage: (id: string, data: { language?: string; code?: string; status?: string }) =>
    api.put(`/talent-registration/admin/languages/${id}`, data),
  adminUpdateCandidateProfile: (id: string, data: any) =>
    api.put(`/talent-registration/admin/update-profile/${id}`, data),
};




// Zenemoo Scheduled Email Engine API
export const scheduledEmailApi = {
  getScheduled: (params?: { status?: string; page?: number; pageSize?: number; limit?: number }) => api.get('/emails/scheduled', { params }),
  getScheduledById: (id: string) => api.get(`/emails/scheduled/${id}`),
  createScheduled: (data: any) => api.post('/emails/scheduled', data, { timeout: 90000 }),
  updateScheduled: (id: string, data: any) => api.patch(`/emails/scheduled/${id}`, data, { timeout: 90000 }),
  cancelScheduled: (id: string) => api.post(`/emails/scheduled/${id}/cancel`),
  retryScheduled: (id: string, data?: any) => api.post(`/emails/scheduled/${id}/retry`, data),
};

// AI Data Portfolio & Dataset Management API (Timeout set to 3 minutes for large audio/video file uploads)
export const datasetApi = {
  getDatasets: (params?: { search?: string; category?: string; status?: string }, signal?: AbortSignal) =>
    api.get('/datasets', { params, signal }),
  getDatasetBySlugOrId: (identifier: string) =>
    api.get(`/datasets/${identifier}`),
  createDataset: (data: { name: string; description?: string; language?: string }) =>
    api.post('/datasets', data),
  updateDataset: (datasetId: string, data: { name?: string; description?: string; language?: string; status?: 'active' | 'draft' | 'archived' | string }) =>
    api.put(`/datasets/${datasetId}`, data),
  createFolder: (datasetId: string, data: { folderName: string }) =>
    api.post(`/datasets/${datasetId}/folders`, data),
  uploadFile: (datasetId: string, data: { fileName: string; fileType?: string; mimeType?: string; fileSize?: number; base64Data?: string; driveUrl?: string; driveFolderId?: string }) =>
    api.post(`/datasets/${datasetId}/upload`, data, { timeout: 180000 }),
  uploadChunk: (datasetId: string, data: { uploadId: string; chunkIndex: number; totalChunks: number; fileName: string; fileType?: string; mimeType?: string; fileSize?: number; chunkData: string; driveFolderId?: string }) =>
    api.post(`/datasets/${datasetId}/upload-chunk`, data, { timeout: 60000 }),
  fetchLinkMetadata: (driveUrl: string) =>
    api.post('/datasets/fetch-link-metadata', { driveUrl }),
  deleteFile: (fileId: string) =>
    api.delete(`/datasets/files/${fileId}`),
  deleteDataset: (datasetId: string) =>
    api.delete(`/datasets/${datasetId}`),
  getFileContent: (fileId: string) =>
    api.get(`/datasets/files/${fileId}/content`),
  downloadFileUrl: (fileId: string) =>
    `${api.defaults.baseURL || '/api'}/datasets/files/${fileId}/download`,
};

// ZENEMOO Private Documents & NDA Vault API
export const privateDocumentApi = {
  getStats: () =>
    api.get('/private-documents/stats'),
  getDocuments: (
    params?: {
      search?: string;
      document_type?: string;
      document_status?: string;
      access_classification?: string;
      signing_status?: string;
      expiring_soon?: boolean | string;
      page?: number;
      limit?: number;
      sortBy?: string;
      sortOrder?: 'asc' | 'desc';
    },
    signal?: AbortSignal
  ) => api.get('/private-documents', { params, signal }),
  getDocumentById: (id: string) =>
    api.get(`/private-documents/${id}`),
  createDocument: (data: {
    title: string;
    company_name: string;
    document_type: string;
    access_classification?: string;
    nda_type?: string;
    signing_status?: string;
    project_name?: string;
    company_ref_number?: string;
    contact_person?: string;
    contact_email?: string;
    contact_phone?: string;
    effective_date?: string;
    expiry_date?: string;
    signed_date?: string;
    renewal_date?: string;
    tags?: string[];
    internal_notes?: string;
    external_reference_url?: string;
    file_base64?: string;
    pdf_base64?: string;
    original_filename: string;
  }) => api.post('/private-documents', data, { timeout: 180000 }),
  updateDocument: (id: string, data: any) =>
    api.patch(`/private-documents/${id}`, data),
  uploadVersion: (id: string, data: { file_base64?: string; pdf_base64?: string; original_filename?: string; change_note?: string }) =>
    api.post(`/private-documents/${id}/versions`, data, { timeout: 180000 }),
  archiveDocument: (id: string, unarchive: boolean = false) =>
    api.patch(`/private-documents/${id}/archive`, { unarchive }),
  deleteDocument: (id: string) =>
    api.delete(`/private-documents/${id}`),
  previewBlob: (id: string, version?: number) =>
    api.get(`/private-documents/${id}/preview`, {
      params: version ? { version } : undefined,
      responseType: 'blob',
    }),
  downloadBlob: (id: string, version?: number) =>
    api.get(`/private-documents/${id}/download`, {
      params: version ? { version } : undefined,
      responseType: 'blob',
    }),
  exportMetadata: (format: 'csv' | 'json' = 'csv') =>
    api.get('/private-documents/export', {
      params: { format },
      responseType: 'blob',
    }),
};


// ZENEMOO Book a Call System API
export const bookingApi = {
  getAvailability: (date: string, timezone?: string) =>
    api.get('/bookings/availability', { params: { date, timezone } }),
  getMonthAvailability: (month: string, timezone?: string) =>
    api.get('/bookings/availability', { params: { month, timezone } }),
  createBooking: (data: {
    fullName: string;
    email: string;
    phone: string;
    companyName: string;
    notes?: string;
    slot: string;
    turnstileToken: string;
  }) => api.post('/bookings', data),
  getBookingById: (bookingId: string) =>
    api.get(`/bookings/${encodeURIComponent(bookingId)}`),
  getAdminBookings: (params?: { search?: string; status?: string; meetingStatus?: string; emailStatus?: string; timeframe?: string; date?: string; page?: number; limit?: number; sortBy?: string }) =>
    deduplicatedGet('/bookings/admin/list', { params }),
  generateMeetingLink: (id: string) =>
    api.post(`/bookings/admin/${encodeURIComponent(id)}/generate-meeting`),
  resendEmail: (id: string, emailType: 'customer_confirmation' | 'admin_confirmation' | 'customer_reminder' | 'admin_reminder') =>
    api.post(`/bookings/admin/${encodeURIComponent(id)}/resend-email`, { emailType }),
  updateAdminBooking: (id: string, data: { status?: string; adminNotes?: string }) =>
    api.patch(`/bookings/admin/${encodeURIComponent(id)}`, data),
  deleteAdminBooking: (id: string) =>
    api.delete(`/bookings/admin/${encodeURIComponent(id)}`),
  getAdminAvailability: () =>
    api.get('/bookings/admin/availability'),
  updateAdminAvailability: (data: any) =>
    api.put('/bookings/admin/availability', data),
  applyAdminAvailabilityRule: (data: any) =>
    api.post('/bookings/admin/availability/apply-rule', data),
  previewAffectedDates: (data: any) =>
    api.post('/bookings/admin/availability/preview-affected', data),

  // Admin Events & Client Meetings Endpoints
  getAdminEvents: (params?: { eventType?: string; status?: string; startDate?: string; endDate?: string; search?: string; page?: number; limit?: number; sortBy?: string }) =>
    api.get('/bookings/admin/events', { params }),
  createAdminEvent: (data: any) =>
    api.post('/bookings/admin/events', data),
  checkEventConflict: (data: { startTimeIso: string; endTimeIso: string; excludeEventId?: string }) =>
    api.post('/bookings/admin/events/check-conflict', data),
  getAdminEventById: (id: string) =>
    api.get(`/bookings/admin/events/${encodeURIComponent(id)}`),
  updateAdminEvent: (id: string, data: any) =>
    api.put(`/bookings/admin/events/${encodeURIComponent(id)}`, data),
  deleteAdminEvent: (id: string) =>
    api.delete(`/bookings/admin/events/${encodeURIComponent(id)}`),
  resendClientMeetingEmail: (id: string, emailType: 'confirmation' | 'reminder' = 'confirmation') =>
    api.post(`/bookings/admin/events/${encodeURIComponent(id)}/resend-email`, { emailType }),
  generateMeetingForAdminEvent: (id: string) =>
    api.post(`/bookings/admin/events/${encodeURIComponent(id)}/generate-meeting`),
};

// ZENEMOO Google Group Management API
export const googleGroupApi = {
  getOverview: (params?: { forceRefresh?: boolean }) =>
    api.get('/admin/google-group/overview', { params }),
  getPendingMembers: (
    params?: {
      page?: number;
      pageSize?: number;
      search?: string;
      category?: string;
      categoryFilter?: string;
      vendor?: string;
      vendorFilter?: string;
      forceRefresh?: boolean;
    },
    signal?: AbortSignal
  ) => api.get('/admin/google-group/pending', { params, signal }),
  getMembers: (params?: { page?: number; pageSize?: number; search?: string; originFilter?: string; forceRefresh?: boolean }, signal?: AbortSignal) =>
    api.get('/admin/google-group/members', { params, signal }),
  getExclusions: () =>
    deduplicatedGet('/admin/google-group/exclusions'),
  restoreExclusion: (email: string) =>
    api.delete(`/admin/google-group/exclusions/${encodeURIComponent(email)}`),
  triggerSync: (data?: { limit?: number; emails?: string[] }) =>
    api.post('/admin/google-group/sync', data),
  getSyncStatus: () =>
    api.get('/admin/google-group/sync-status'),
  removeMember: (email: string) =>
    api.delete(`/admin/google-group/members/${encodeURIComponent(email)}`),
};

// ZENEMOO Announcements / Public Ticker API
export interface PublicAnnouncementItem {
  id: string;
  message: string;
  linkUrl: string;
  linkText: string;
  icon: string;
}

export interface AdminAnnouncementItem {
  id: string;
  title: string;
  message: string;
  linkUrl: string;
  linkText: string;
  icon: string;
  active: boolean;
  priority: number;
  sortOrder: number;
  startAt: string | null;
  endAt: string | null;
  createdAt: string;
  updatedAt: string;
  createdBy: string;
  computedStatus: 'active' | 'scheduled' | 'disabled' | 'expired';
}

export const announcementApi = {
  getActiveAnnouncements: () =>
    deduplicatedGet<{ success: boolean; count: number; data: PublicAnnouncementItem[] }>('/announcements/active'),
  getAdminAnnouncements: (status?: string) =>
    api.get<{ success: boolean; count: number; filter: string; data: AdminAnnouncementItem[] }>('/admin/announcements', { params: { status } }),
  createAnnouncement: (data: {
    title?: string;
    message: string;
    linkUrl?: string;
    linkText?: string;
    icon?: string;
    priority?: number;
    sortOrder?: number;
    active?: boolean;
    startAt?: string | null;
    endAt?: string | null;
  }) => api.post<{ success: boolean; message: string; data: AdminAnnouncementItem }>('/admin/announcements', data),
  updateAnnouncement: (id: string, data: Partial<AdminAnnouncementItem>) =>
    api.patch<{ success: boolean; message: string; data: AdminAnnouncementItem }>(`/admin/announcements/${encodeURIComponent(id)}`, data),
  toggleAnnouncementStatus: (id: string, active: boolean) =>
    api.patch<{ success: boolean; message: string; data: AdminAnnouncementItem }>(`/admin/announcements/${encodeURIComponent(id)}/status`, { active }),
  reorderAnnouncements: (orderedIds: string[]) =>
    api.patch<{ success: boolean; message: string; data: AdminAnnouncementItem[] }>('/admin/announcements/reorder', { orderedIds }),
  deleteAnnouncement: (id: string) =>
    api.delete<{ success: boolean; message: string }>(`/admin/announcements/${encodeURIComponent(id)}`),
};

export interface ShortenerLinkItem {
  code: string;
  destination_url: string;
  title: string;
  notes?: string;
  status: 'active' | 'disabled';
  is_active: boolean;
  created_at: string;
  updated_at: string;
  created_by: string;
  expires_at: string | null;
  clicks: number;
  unique_clicks?: number;
  last_clicked_at?: string | null;
  history?: Array<{
    action: string;
    timestamp: string;
    user: string;
    previous_destination?: string;
    new_destination?: string;
  }>;
}

export interface ShortenerStats {
  total_links: number;
  active_links: number;
  disabled_links: number;
  expired_links: number;
  created_this_month: number;
  total_clicks: number;
  unique_clicks?: number;
  is_kv_live: boolean;
  production_domain: string;
}

export const shortenerApi = {
  getStats: () =>
    api.get<{ success: boolean; stats: ShortenerStats }>('/shortener/stats'),
  getLinks: (params?: { search?: string; status?: string; page?: number; limit?: number }) =>
    api.get<{
      success: boolean;
      links: ShortenerLinkItem[];
      total: number;
      page: number;
      limit: number;
      totalPages: number;
      is_kv_live: boolean;
    }>('/shortener/links', { params }),
  getLink: (code: string, track = false) =>
    api.get<{ success: boolean; link: ShortenerLinkItem }>(`/shortener/links/${encodeURIComponent(code)}${track ? '?track=true' : ''}`),
  createLink: (data: {
    destination_url: string;
    custom_code?: string;
    title?: string;
    notes?: string;
    expires_at?: string | null;
  }) => api.post<{ success: boolean; message: string; link: ShortenerLinkItem }>('/shortener/links', data),
  updateLink: (
    code: string,
    data: {
      destination_url?: string;
      title?: string;
      notes?: string;
      expires_at?: string | null;
      status?: 'active' | 'disabled';
    }
  ) => api.patch<{ success: boolean; message: string; link: ShortenerLinkItem }>(`/shortener/links/${encodeURIComponent(code)}`, data),
  toggleStatus: (code: string) =>
    api.patch<{ success: boolean; message: string; link: ShortenerLinkItem }>(`/shortener/links/${encodeURIComponent(code)}/status`),
  deleteLink: (code: string) =>
    api.delete<{ success: boolean; message: string }>(`/shortener/links/${encodeURIComponent(code)}`),
  exportCsvUrl: () => `${rawApiUrl}/shortener/export/csv`,
};

// Staff ID Card Generator APIs & Interfaces
export interface StaffCardFieldVisibility {
  designation?: boolean;
  staff_id?: boolean;
  email?: boolean;
  phone?: boolean;
  department?: boolean;
  joining_year?: boolean;
  qr_code?: boolean;
}

export interface StaffIdCardItem {
  id?: string;
  staff_id: string;
  team_member_id?: string | null;
  mode: 'manual' | 'fetched';
  card_full_name: string;
  card_designation?: string;
  card_department?: string;
  card_email?: string;
  card_phone?: string;
  card_photo_url?: string;
  card_photo_public_id?: string;
  card_photo_is_owned?: boolean;
  card_joining_year?: string;
  qr_destination_url?: string;
  field_visibility?: StaffCardFieldVisibility;
  theme_preset?: string;
  notes?: string;
  created_by?: string;
  created_at?: string;
  updated_at?: string;
}

export interface PeopleDirectoryItem {
  personKey: string;
  primaryName: string;
  altNames: string[];
  primaryEmail: string;
  primaryPhone: string;
  allPhones: string[];
  sourceTags: string[];
  activityCount: number;
  firstSeenAt: string | null;
  lastActivityAt: string | null;
  isSuppressed: boolean;
}

export interface PersonTimelineActivity {
  stepNumber: number;
  uid: string;
  source: string;
  sourceLabel: string;
  sourceShortLabel: string;
  category: string;
  protected: boolean;
  removableActions: string[];
  recordId: string;
  referenceCode?: string | null;
  title: string;
  subtitle?: string;
  timestamp: string | null;
  status: string;
  usedName?: string;
  usedEmail?: string;
  usedPhone?: string;
  details?: Record<string, any>;
}

export interface PersonFootprintResponse {
  success: boolean;
  person: {
    personKey: string;
    primaryName: string;
    allNames: string[];
    primaryEmail: string;
    allEmails: string[];
    primaryPhone: string;
    allPhones: string[];
    firstSeenAt: string | null;
    lastActivityAt: string | null;
    totalActivities: number;
    removableCount: number;
    protectedCount: number;
    isSuppressed: boolean;
    suppression?: any;
    googleGroupStatus?: {
      configured: boolean;
      isMember: boolean;
      isExcluded: boolean;
      excludedAt?: string | null;
      joinedAt?: string | null;
      groupEmail: string;
    };
  };
  timeline: PersonTimelineActivity[];
}

export const peopleDirectoryApi = {
  getDirectory: (
    params?: {
      page?: number;
      pageSize?: number;
      search?: string;
      source?: string;
      sort?: string;
      forceRefresh?: boolean;
      includeStats?: boolean;
    },
    signal?: AbortSignal
  ) => api.get('/admin/people', { params, signal }),
  getFootprint: (params: { personKey?: string; email?: string; phone?: string }, signal?: AbortSignal) =>
    api.get<PersonFootprintResponse>('/admin/people/footprint', { params, signal }),
  removeData: (data: {
    mode: 'single' | 'bulk';
    source?: string;
    recordId?: string;
    email?: string;
    phone?: string;
    fullName?: string;
    action?: string;
    items?: Array<{ source: string; recordId: string; email?: string; action?: string }>;
    excludeGoogleGroup?: boolean;
    addSuppression?: boolean;
    reason?: string;
  }) => api.post('/admin/people/remove', data),
  suppressPerson: (data: { email: string; phone?: string; fullName?: string; reason?: string }) =>
    api.post('/admin/people/suppression', data),
  unsuppressPerson: (email: string) =>
    api.delete(`/admin/people/suppression/${encodeURIComponent(email)}`),
};

export const staffIdCardApi = {
  lookup: (query: string) =>
    deduplicatedGet<{ success: boolean; found: boolean; count: number; records: any[] }>(
      `/staff-id-cards/lookup?query=${encodeURIComponent(query)}`
    ),
  lookupByStaffId: (staffId: string) =>
    deduplicatedGet<{ success: boolean; found: boolean; count: number; records: any[] }>(
      `/team/by-staff/${encodeURIComponent(staffId)}`
    ),
  getSavedCards: (search = '') =>
    api.get<{ success: boolean; count: number; cards: StaffIdCardItem[] }>(
      `/staff-id-cards${search ? `?search=${encodeURIComponent(search)}` : ''}`
    ),
  getCardById: (id: string) =>
    api.get<{ success: boolean; card: StaffIdCardItem; sourceMember?: any; sourceMemberMissing?: boolean }>(
      `/staff-id-cards/${encodeURIComponent(id)}`
    ),
  saveCard: (data: Partial<StaffIdCardItem>) =>
    api.post<{ success: boolean; message: string; card: StaffIdCardItem }>('/staff-id-cards', data),
  deleteCard: (id: string) =>
    api.delete<{ success: boolean; message: string; deletedId: string }>(`/staff-id-cards/${encodeURIComponent(id)}`),
  uploadPhoto: (formData: FormData) =>
    api.post<{ success: boolean; message: string; secure_url: string; public_id: string; is_card_owned: boolean }>(
      '/staff-id-cards/upload-photo',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    ),
};

export interface BirthdaySettings {
  id: string;
  is_enabled: boolean;
  sender_name: string;
  sender_email: string;
  send_window_start_ist: string;
  send_window_end_ist: string;
  feb29_fallback: '02-28' | '03-01';
  subject_template: string;
  message_template: string;
  last_processed_ist_date: string | null;
}

export interface BirthdayCandidate {
  id: string;
  full_name: string;
  email: string;
  date_of_birth: string;
  member_status: string;
  turning_age: number | null;
  is_suppressed: boolean;
  effective_status: 'pending' | 'sent' | 'failed' | 'skipped_dnc';
  sent_status: string | null;
  sent_at: string | null;
  error_message: string | null;
}

export interface BirthdayEmailLog {
  id: string;
  registration_id: string;
  full_name: string;
  email: string;
  sent_year: number;
  sent_ist_date: string;
  status: string;
  message_id: string;
  error_message: string;
  trigger_source: string;
  sent_at: string;
}

export const birthdayWishesApi = {
  getOverview: () =>
    api.get<{
      success: boolean;
      migrationPending?: boolean;
      todayIstDate: string;
      currentIstTime: string;
      settings: BirthdaySettings;
      todayCandidates: BirthdayCandidate[];
      stats: {
        todayCount: number;
        sentTodayCount: number;
        pendingTodayCount: number;
        suppressedTodayCount: number;
        sentThisYearCount: number;
      };
    }>('/admin/birthdays/overview'),
  updateSettings: (data: Partial<BirthdaySettings>) =>
    api.put<{ success: boolean; message: string; settings: BirthdaySettings }>('/admin/birthdays/settings', data),
  getLogs: (page = 1, pageSize = 10) =>
    api.get<{
      success: boolean;
      data: BirthdayEmailLog[];
      page: number;
      pageSize: number;
      total: number;
      totalPages: number;
    }>('/admin/birthdays/logs', { params: { page, pageSize } }),
  sendTest: (data: {
    testEmail: string;
    sampleName?: string;
    subject_template?: string;
    message_template?: string;
    sender_name?: string;
    sender_email?: string;
  }) => api.post<{ success: boolean; message: string; messageId?: string }>('/admin/birthdays/send-test', data),
  sendIndividual: (registrationId: string) =>
    api.post<{ success: boolean; message: string; messageId?: string }>('/admin/birthdays/send-individual', {
      registrationId,
    }),
  runNow: () =>
    api.post<{
      success: boolean;
      message: string;
      processed: number;
      sent: number;
      skippedDnc: number;
      failed: number;
    }>('/admin/birthdays/run-now'),
};





