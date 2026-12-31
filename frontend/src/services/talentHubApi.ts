import axios from 'axios';

const getApiBaseUrl = (): string => {
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname;
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '0.0.0.0' || hostname === '') {
      return 'http://localhost:5000/api';
    }
  }
  let envUrl = (import.meta as any).env?.VITE_API_URL || 'https://zenemootech-api.onrender.com/api';
  envUrl = envUrl.replace(/\/+$/, '');
  return envUrl.endsWith('/api') ? envUrl : `${envUrl}/api`;
};

const createAuthHeaders = (token: string) => ({
  headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  },
});

const isInvalidToken = (token: any): boolean => {
  return !token || typeof token !== 'string' || !token.trim();
};

export const talentHubApi = {
  /**
   * Fetch authenticated talent profile, registered languages, and experiences.
   */
  async getProfile(token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/me`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Fetch dynamic profile form configuration (dynamic questions, supported languages, role/capability options).
   */
  async getProfileFormConfig(token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/profile-form-config`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Update the authenticated talent's own profile.
   */
  async updateProfile(payload: Record<string, any>, token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.put(`${baseUrl}/talent-hub/profile`, payload, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Lightweight update for only date_of_birth (low-egress).
   */
  async updateDateOfBirth(dateOfBirth: string, token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.patch(
      `${baseUrl}/talent-hub/profile/dob`,
      { date_of_birth: dateOfBirth },
      createAuthHeaders(token)
    );
    return response.data;
  },


  /**
   * Fetch all active opportunities.
   */
  async getOpportunities(token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token', opportunities: [] };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/opportunities`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Fetch details of a specific active opportunity.
   */
  async getOpportunityById(id: string, token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/opportunities/${id}`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Fetch applications submitted by the authenticated talent.
   */
  async getApplications(token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token', applications: [] };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/applications`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Fetch a single application by ID (IDOR-protected on backend).
   */
  async getApplicationById(id: string, token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/applications/${id}`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Append answers ONLY for newly added questions on an existing application.
   */
  async submitMissingApplicationAnswers(
    applicationId: string,
    answers: Record<string, any>,
    token: string
  ) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.patch(
      `${baseUrl}/talent-hub/applications/${applicationId}/answers`,
      { answers },
      createAuthHeaders(token)
    );
    return response.data;
  },

  /**
   * Submit an application for an active opportunity.
   */
  async submitApplication(
    opportunityId: string,
    payload: { answers: Record<string, any>; applicant_phone?: string; referral_code?: string; ref?: string },
    token: string
  ) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.post(
      `${baseUrl}/talent-hub/opportunities/${opportunityId}/apply`,
      payload,
      createAuthHeaders(token)
    );
    return response.data;
  },

  /**
   * Fetch authenticated talent's referral profile, statistics, opportunity referrals, and referred members list.
   */
  async getReferrals(token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing or empty auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/referrals`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Fetch all active custom WhatsApp groups for the authenticated talent.
   */
  async getAllOpportunityWhatsappGroups(token: string) {
    if (isInvalidToken(token)) {
      return { success: false, groups: {} };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(`${baseUrl}/talent-hub/opportunities-whatsapp-groups`, createAuthHeaders(token));
    return response.data;
  },

  /**
   * Fetch custom WhatsApp group for a specific opportunity.
   */
  async getOpportunityWhatsappGroup(opportunityId: string, token: string) {
    if (isInvalidToken(token)) {
      return { success: false, hasCustomGroup: false };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.get(
      `${baseUrl}/talent-hub/opportunities/${opportunityId}/whatsapp-group`,
      createAuthHeaders(token)
    );
    return response.data;
  },

  /**
   * Create, update, or disable custom WhatsApp group for a specific opportunity.
   */
  async setOpportunityWhatsappGroup(
    opportunityId: string,
    whatsappGroupUrlOrOptions: string | { whatsappGroupUrl?: string; disabled?: boolean; clearCustom?: boolean },
    token: string
  ) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const payload =
      typeof whatsappGroupUrlOrOptions === 'string'
        ? { whatsapp_group_url: whatsappGroupUrlOrOptions }
        : whatsappGroupUrlOrOptions.disabled
        ? { disabled: true, clear_custom: Boolean(whatsappGroupUrlOrOptions.clearCustom) }
        : { whatsapp_group_url: whatsappGroupUrlOrOptions.whatsappGroupUrl || '' };

    const response = await axios.put(
      `${baseUrl}/talent-hub/opportunities/${opportunityId}/whatsapp-group`,
      payload,
      createAuthHeaders(token)
    );
    return response.data;
  },

  /**
   * Remove custom WhatsApp group for a specific opportunity.
   */
  async deleteOpportunityWhatsappGroup(opportunityId: string, token: string) {
    if (isInvalidToken(token)) {
      return { success: false, message: 'Missing auth token' };
    }
    const baseUrl = getApiBaseUrl();
    const response = await axios.delete(
      `${baseUrl}/talent-hub/opportunities/${opportunityId}/whatsapp-group`,
      createAuthHeaders(token)
    );
    return response.data;
  },
};

