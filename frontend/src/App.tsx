import React, { useState, useEffect } from 'react';
import { CursorSpotlight } from './components/CursorSpotlight';
import { ThreeNeuralBackground } from './components/ThreeNeuralBackground';
import { TopSocialAnnouncementBar } from './components/TopSocialAnnouncementBar';
import { Navbar } from './components/Navbar';
import { Hero } from './components/Hero';
import { TelemetryStats } from './components/TelemetryStats';
import { AIPlayground } from './components/AIPlayground';
import { Services } from './components/Services';
import { Languages } from './components/Languages';
import { Architecture } from './components/Architecture';
import { Partner } from './components/Partner';
import { GovernmentRecognition } from './components/GovernmentRecognition';
import { Team } from './components/Team';
import { Contact } from './components/Contact';
import { Footer } from './components/Footer';
import { AdminDashboard } from './components/AdminDashboard';
import { TeamDirectoryPage } from './components/TeamDirectoryPage';
import { TeamMemberProfilePage } from './components/TeamMemberProfilePage';
import { OpportunitiesPage } from './components/OpportunitiesPage';
import { OpportunityDetailPage } from './components/OpportunityDetailPage';
import { PrivacyPolicyPage } from './components/PrivacyPolicyPage';
import { TermsConditionsPage } from './components/TermsConditionsPage';
import { ForgotPasswordPage } from './components/ForgotPasswordPage';
import { VerifyOtpPage } from './components/VerifyOtpPage';
import { ResetPasswordPage } from './components/ResetPasswordPage';
import { ZenemooAiPage } from './components/ZenemooAiPage';
import { ZenemooAiDrawer } from './components/ZenemooAiDrawer';
import { MobileBottomNav } from './components/MobileBottomNav';
import { SubscribeModal } from './components/SubscribeModal';
import { ZenemooNotificationPrompt } from './components/ZenemooNotificationPrompt';
import { NotificationToast } from './components/NotificationToast';
import { ZenemooAppUpdatePrompt } from './components/ZenemooAppUpdatePrompt';
import { UnsubscribePage } from './components/UnsubscribePage';
import { NotFoundPage } from './components/NotFoundPage';
import { ScrollProgressButton } from './components/ScrollProgressButton';
import { ZenemooCookieConsent } from './components/ZenemooCookieConsent';

import { TeamLoginPage } from './components/TeamLoginPage';
import { HRLoginPage } from './components/HRLoginPage';
import { TeamDashboard } from './components/TeamDashboard';
import { HRDashboard } from './components/HRDashboard';
import { ReviewsPage } from './components/ReviewsPage';
import { ZenemooTalentRegistrationPage } from './components/ZenemooTalentRegistrationPage';
import { AiDataPortfolioPage } from './components/AiDataPortfolioPage';
import { PublicDatasetDetailPage } from './components/PublicDatasetDetailPage';
import { ZenemooAndroidAppPage } from './components/ZenemooAndroidAppPage';
import { ZenemooAppsHubPage } from './components/ZenemooAppsHubPage';
import { ZenemooTeamPortalPage } from './components/ZenemooTeamPortalPage';
import { ZenemooTeamAndroidAppPage } from './components/ZenemooTeamAndroidAppPage';
import { ZenemooBookingPage } from './components/ZenemooBookingPage';
import { ZenemooWebsiteDirectoryPage } from './components/ZenemooWebsiteDirectoryPage';
import { SupportZenemooPage } from './components/SupportZenemooPage';
import { ZenemooPayPage } from './components/ZenemooPayPage';
import { ZenemooReceiptVerifyPage } from './components/ZenemooReceiptVerifyPage';
import { PublicPaymentReceiptPage } from './components/PublicPaymentReceiptPage';
import { ZenemooApplicationVerifyPage } from './components/ZenemooApplicationVerifyPage';
import { ZenemooCompanyPortfolioPage } from './components/ZenemooCompanyPortfolioPage';
import { ZenemooImageGalleryPage } from './components/ZenemooImageGalleryPage';
import { ZenemooTalentHubPage } from './components/talent-hub/ZenemooTalentHubPage';
import { ZenemooTeamJoinPage } from './components/ZenemooTeamJoinPage';
import { ZenemooPoolPage } from './components/pool/ZenemooPoolPage';
import { ZenemooPoolHistoryPage } from './components/pool/ZenemooPoolHistoryPage';
import { ZenemooRedirectGateway } from './components/ZenemooRedirectGateway';
import { AdminQrCodeStudioTab } from './components/AdminQrCodeStudioTab';
import { OpportunityWorkGuidePage } from './components/OpportunityWorkGuidePage';
import { TalentHubAuthProvider, useTalentHubAuth } from './components/talent-hub/TalentHubAuthContext';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { extractAndStoreReferralCode } from './lib/opportunityApplicationStore';
import { getAuthReturnDestination, clearAuthReturnDestination } from './lib/authReturnRouting';
import { getPortalSessionToken, clearPortalSession } from './lib/portalSession';
import { useActiveLogo } from './lib/useActiveLogo';

function AppInner() {
  const { authState, isRegistered, session } = useTalentHubAuth();
  const { logoUrl } = useActiveLogo();
  const [currentRoute, setCurrentRoute] = useState<
    'home' | 'admin' | 'email' | 'team-login' | 'team-dashboard' | 'hr-login' | 'hr-dashboard' | 'team-directory' | 'team-profile' | 'team-join' | 'opportunities' | 'opportunity-detail' | 'opportunity-guide' | 'privacy' | 'terms' | 'forgot-password' | 'forgot-password-verify' | 'forgot-password-reset' | 'zenemooai' | 'unsubscribe' | 'reviews' | 'talent-registration' | 'talent-hub' | 'talent-hub-dashboard' | 'talent-hub-profile' | 'talent-hub-opportunities' | 'talent-hub-applications' | 'talent-hub-referrals' | 'talent-hub-team' | 'talent-hub-payments' | 'talent-hub-pools' | 'talent-hub-support' | 'talent-hub-support-history' | 'ai-data' | 'ai-data-detail' | 'app-hub' | 'app-android' | 'app-team-android' | 'team-portal' | 'book-a-call' | 'sitemap' | 'support-zenemoo' | 'pay' | 'receipt-verify' | 'public-payment-receipt' | 'application-verify' | 'portfolio' | 'image-gallery' | 'pool' | 'pool-detail' | 'pool-history' | 'redirect-gateway' | 'qr-studio' | '404'
  >('home');
  const [selectedShortCode, setSelectedShortCode] = useState<string>('');
  const [selectedPoolPublicId, setSelectedPoolPublicId] = useState<string>('');
  const [selectedReceiptNo, setSelectedReceiptNo] = useState<string>('');
  const [selectedZenemooPaymentId, setSelectedZenemooPaymentId] = useState<string>('');
  const [selectedDatasetSlug, setSelectedDatasetSlug] = useState<string>('');
  const [selectedOpportunityId, setSelectedOpportunityId] = useState<string>('');
  const [selectedTeamSlug, setSelectedTeamSlug] = useState<string>('');
  const [resetEmail, setResetEmail] = useState<string>('');
  const [resetChannel, setResetChannel] = useState<'telegram' | 'email'>('telegram');
  const [verifiedOtp, setVerifiedOtp] = useState<string>('');
  const [isAiDrawerOpen, setIsAiDrawerOpen] = useState(false);
  const [portalUser, setPortalUser] = useState<any>(() => {
    try {
      const saved = localStorage.getItem('zenemoo_portal_user');
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });

  const isAndroidApp = typeof window !== 'undefined' && Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  const [isAppInitializing, setIsAppInitializing] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const isAndroid = Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
    const isRootPath = (window.location.pathname === '/' || window.location.pathname === '') && !window.location.hash;
    return isAndroid && isRootPath;
  });

  // Set is-android-app class on html root for Android specific styling / safe-area insets
  useEffect(() => {
    if (isAndroidApp) {
      document.documentElement.classList.add('is-android-app');
    } else {
      document.documentElement.classList.remove('is-android-app');
    }
  }, [isAndroidApp]);

  // Synchronize Talent Hub route when user is authenticated & registered
  useEffect(() => {
    if (session && isRegistered === true && currentRoute === 'talent-hub') {
      window.history.replaceState(null, '', '/talent-hub/dashboard');
      setCurrentRoute('talent-hub-dashboard');
    }
  }, [session, isRegistered, currentRoute]);

  // Native Android startup session state machine
  useEffect(() => {
    if (!isAppInitializing) return;

    let isMounted = true;
    const fallbackTimer = setTimeout(() => {
      if (isMounted && isAppInitializing) {
        setIsAppInitializing(false);
      }
    }, 2500);

    // Wait until auth state is determined
    if (authState === 'checkingSession' || authState === 'loadingProfile') {
      return () => {
        isMounted = false;
        clearTimeout(fallbackTimer);
      };
    }

    if (authState === 'unauthenticated' || !session) {
      setCurrentRoute('home');
      setIsAppInitializing(false);
    } else {
      // Valid session restored
      if (isRegistered === true) {
        window.history.replaceState(null, '', '/talent-hub/dashboard');
        setCurrentRoute('talent-hub-dashboard');
      } else {
        window.history.replaceState(null, '', '/talent-hub');
        setCurrentRoute('talent-hub');
      }
      setIsAppInitializing(false);
    }

    return () => {
      isMounted = false;
      clearTimeout(fallbackTimer);
    };
  }, [isAppInitializing, authState, isRegistered, session]);

  // Native Android deep link route listener
  useEffect(() => {
    if (!isAndroidApp) return;

    const handleIncomingDeepLink = (url: string) => {
      if (!url) return;
      if (url.startsWith('zenemoo://auth/callback') || url.includes('auth/callback')) {
        setIsAppInitializing(false);

        const storedDest = getAuthReturnDestination();
        if (storedDest?.intent === 'pool' || storedDest?.intent === 'pool-history' || storedDest?.path?.startsWith('/pool')) {
          if (storedDest.path.startsWith('/pool/')) {
            const rawPath = storedDest.path.replace('/pool/', '').replace(/^\//, '');
            const pId = rawPath.split('?')[0].split('#')[0];
            setSelectedPoolPublicId(decodeURIComponent(pId || ''));
            setCurrentRoute('pool-detail');
            if (storedDest.path.includes('?')) {
              const queryPart = storedDest.path.substring(storedDest.path.indexOf('?'));
              if (typeof window !== 'undefined' && window.history?.replaceState) {
                window.history.replaceState(null, '', `/pool/${pId}${queryPart}`);
              }
            }
          } else if (storedDest.path === '/pool/history' || storedDest.intent === 'pool-history') {
            setCurrentRoute('pool-history');
          } else {
            setCurrentRoute('pool');
          }
          return;
        }

        if (isRegistered === true) {
          window.history.replaceState(null, '', '/talent-hub/dashboard');
          setCurrentRoute('talent-hub-dashboard');
        } else {
          window.history.replaceState(null, '', '/talent-hub');
          setCurrentRoute('talent-hub');
        }
      }
    };

    let appUrlHandle: any = null;
    CapApp.addListener('appUrlOpen', ({ url }) => {
      handleIncomingDeepLink(url);
    }).then((handle) => {
      appUrlHandle = handle;
    });

    CapApp.getLaunchUrl().then((launch) => {
      if (launch?.url) {
        handleIncomingDeepLink(launch.url);
      }
    });

    return () => {
      if (appUrlHandle?.remove) appUrlHandle.remove();
    };
  }, [isAndroidApp, isRegistered]);

  // Native Android hardware back button handler
  useEffect(() => {
    if (!isAndroidApp) return;

    let backHandle: any = null;
    CapApp.addListener('backButton', () => {
      if (
        currentRoute === 'talent-hub-profile' ||
        currentRoute === 'talent-hub-opportunities' ||
        currentRoute === 'talent-hub-applications' ||
        currentRoute === 'talent-hub-referrals' ||
        currentRoute === 'talent-hub-team' ||
        currentRoute === 'talent-hub-payments' ||
        currentRoute === 'talent-hub-support' ||
        currentRoute === 'talent-hub-support-history'
      ) {
        window.history.pushState(null, '', '/talent-hub/dashboard');
        setCurrentRoute('talent-hub-dashboard');
      } else if (
        currentRoute === 'talent-hub-dashboard' ||
        currentRoute === 'talent-hub'
      ) {
        window.history.pushState(null, '', '/');
        window.location.hash = '';
        setCurrentRoute('home');
      } else if (currentRoute === 'opportunity-guide') {
        window.history.pushState(null, '', '/talent-hub/opportunities');
        setCurrentRoute('talent-hub-opportunities');
      } else if (currentRoute === 'opportunity-detail') {
        window.history.pushState(null, '', '/opportunities');
        setCurrentRoute('opportunities');
      } else if (currentRoute === 'ai-data-detail') {
        window.history.pushState(null, '', '/project-sample');
        setCurrentRoute('ai-data');
      } else if (currentRoute !== 'home') {
        window.history.pushState(null, '', '/');
        window.location.hash = '';
        setCurrentRoute('home');
      } else {
        CapApp.minimizeApp();
      }
    }).then((handle) => {
      backHandle = handle;
    });

    return () => {
      if (backHandle?.remove) backHandle.remove();
    };
  }, [currentRoute, isAndroidApp]);

  useEffect(() => {
    const checkRoute = () => {
      const path = window.location.pathname.replace(/\/$/, '') || '/';
      const hash = window.location.hash;
      const secretEnvRoute = ((import.meta as any).env?.VITE_ADMIN_ROUTE || '/portal/9KqvA2Nz8').replace(/^\//, '');

      // Dynamic robots protection set below based on matchedRoute

      // Check if path or hash matches secret private admin route
      const hasActiveAdminToken = typeof window !== 'undefined' && !!localStorage.getItem('zenemoo_jwt_token');
      const isForgotPasswordRoute = path.includes('forgot-password') || hash.includes('forgot-password');

      const isSecretAdminRoute =
        !isForgotPasswordRoute &&
        (path === `/${secretEnvRoute}` ||
        path === '/portal/9KqvA2Nz8' ||
        path.startsWith('/portal/9KqvA2Nz8') ||
        path.startsWith(`/${secretEnvRoute}`) ||
        hash === `#${secretEnvRoute}` ||
        hash === '#portal/9KqvA2Nz8' ||
        hash.startsWith('#portal/9KqvA2Nz8') ||
        hash === '#manage/portal/x93LmK/admin' ||
        hash === '#portal-9KqvA2Nz8' ||
        hash.includes('admin_google_callback') ||
        (hasActiveAdminToken && (path.startsWith('/portal') || hash.includes('portal') || path === '/admin')));

      let matchedRoute:
        | 'home'
        | 'admin'
        | 'email'
        | 'team-login'
        | 'team-dashboard'
        | 'hr-login'
        | 'hr-dashboard'
        | 'team-directory'
        | 'team-profile'
        | 'team-join'
        | 'opportunities'
        | 'opportunity-detail'
        | 'opportunity-guide'
        | 'privacy'
        | 'terms'
        | 'forgot-password'
        | 'forgot-password-verify'
        | 'forgot-password-reset'
        | 'zenemooai'
        | 'unsubscribe'
        | 'reviews'
        | 'talent-registration'
        | 'talent-hub'
        | 'talent-hub-dashboard'
        | 'talent-hub-profile'
        | 'talent-hub-opportunities'
        | 'talent-hub-applications'
        | 'talent-hub-referrals'
        | 'talent-hub-team'
        | 'talent-hub-payments'
        | 'talent-hub-pools'
        | 'talent-hub-support'
        | 'talent-hub-support-history'
        | 'ai-data'
        | 'ai-data-detail'
        | 'app-hub'
        | 'app-android'
        | 'app-team-android'
        | 'team-portal'
        | 'book-a-call'
        | 'sitemap'
        | 'support-zenemoo'
        | 'pay'
        | 'receipt-verify'
        | 'public-payment-receipt'
        | 'application-verify'
        | 'portfolio'
        | 'image-gallery'
        | 'pool'
        | 'pool-detail'
        | 'pool-history'
        | 'redirect-gateway'
        | 'qr-studio'
        | '404' = 'home';

      // ── Capture Referral Code from URL parameters & persist across sessions ──
      try {
        extractAndStoreReferralCode();
      } catch (_) {}

      // ── Handle OAuth Callback Intent Routing Boundary ──
      const hasAuthCallback =
        typeof window !== 'undefined' && (
          window.location.search.includes('error=') ||
          window.location.search.includes('code=') ||
          window.location.hash.includes('access_token=') ||
          window.location.hash.includes('error=')
        );

      const storedAuthDest = hasAuthCallback ? getAuthReturnDestination() : null;
      let handledByAuthCallback = false;

      if (storedAuthDest) {
        if (storedAuthDest.intent === 'pool-history' || storedAuthDest.path === '/pool/history') {
          matchedRoute = 'pool-history';
          handledByAuthCallback = true;
        } else if (storedAuthDest.intent === 'pool' || storedAuthDest.path.startsWith('/pool')) {
          if (storedAuthDest.path.startsWith('/pool/')) {
            const rawPath = storedAuthDest.path.replace('/pool/', '').replace(/^\//, '');
            const pId = rawPath.split('?')[0].split('#')[0];
            setSelectedPoolPublicId(decodeURIComponent(pId || ''));
            matchedRoute = 'pool-detail';
            if (storedAuthDest.path.includes('?')) {
              const queryPart = storedAuthDest.path.substring(storedAuthDest.path.indexOf('?'));
              if (typeof window !== 'undefined' && window.history?.replaceState) {
                window.history.replaceState(null, '', `/pool/${pId}${queryPart}`);
              }
            }
          } else {
            matchedRoute = 'pool';
          }
          handledByAuthCallback = true;
        } else if (storedAuthDest.intent === 'talent-hub' || storedAuthDest.path.startsWith('/talent-hub')) {
          matchedRoute = 'talent-hub';
          handledByAuthCallback = true;
        }
        clearAuthReturnDestination();
      }

      if (handledByAuthCallback) {
        // Post-OAuth return path successfully resolved
      } else if (isSecretAdminRoute) {
        matchedRoute = 'admin';
      } else if (
        path === '/team-portal' ||
        path === '/team-portal/' ||
        path === '/team-app' ||
        hash === '#team-portal' ||
        hash === '#/team-portal' ||
        hash === '#team-app'
      ) {
        matchedRoute = 'team-portal';
      } else if (path === '/email' || hash === '#email' || hash === '#/email') {
        matchedRoute = 'email';
      } else if (
        path === '/team/dashboard' ||
        path === '/team/dashboard/' ||
        hash === '#team/dashboard' ||
        hash === '#/team/dashboard' ||
        hash === '#team-dashboard'
      ) {
        matchedRoute = 'team-dashboard';
      } else if (path === '/team-login' || hash === '#team-login' || hash === '#/team-login') {
        const token = getPortalSessionToken();
        const role = (portalUser?.role || '').toLowerCase();
        if (token && portalUser && role !== 'hr') {
          matchedRoute = 'team-dashboard';
        } else {
          matchedRoute = 'team-login';
        }
      } else if (
        path === '/hr/dashboard' ||
        path === '/hr/dashboard/' ||
        hash === '#hr/dashboard' ||
        hash === '#/hr/dashboard' ||
        hash === '#hr-dashboard'
      ) {
        matchedRoute = 'hr-dashboard';
      } else if (path === '/hr-login' || hash === '#hr-login' || hash === '#/hr-login') {
        const token = getPortalSessionToken();
        if (token && portalUser && (portalUser.role === 'hr' || portalUser.role === 'admin')) {
          matchedRoute = 'hr-dashboard';
        } else {
          matchedRoute = 'hr-login';
        }
      } else if (hash === '#admin' || path === '/admin') {
        window.history.replaceState(null, '', '/');
        window.location.hash = '';
        matchedRoute = 'home';
      } else if (path === '/forgot-password' || hash === '#forgot-password' || hash === '#/forgot-password') {
        matchedRoute = 'forgot-password';
      } else if (path === '/forgot-password/verify' || hash === '#forgot-password/verify' || hash === '#/forgot-password/verify') {
        matchedRoute = 'forgot-password-verify';
      } else if (path === '/forgot-password/reset' || hash === '#forgot-password/reset' || hash === '#/forgot-password/reset') {
        matchedRoute = 'forgot-password-reset';
      } else if (path === '/zenemooai' || path === '/ai' || hash === '#zenemooai' || hash === '#ai') {
        matchedRoute = 'zenemooai';
      } else if (path === '/team-directory' || path === '/team-directory/' || hash === '#team-directory' || hash === '#full-team') {
        matchedRoute = 'team-directory';
      } else if (
        path.startsWith('/team/join') ||
        hash.startsWith('#team/join') ||
        path.startsWith('/team-join') ||
        hash.startsWith('#team-join')
      ) {
        matchedRoute = 'team-join';
      } else if (path.startsWith('/team/') || hash.startsWith('#team/')) {
        const slug = path.startsWith('/team/')
          ? path.replace('/team/', '').replace(/^\//, '')
          : hash.replace('#team/', '').replace(/^\//, '');
        setSelectedTeamSlug(slug || '');
        matchedRoute = 'team-profile';
      } else if (
        path === '/privacy' ||
        path === '/privacy/' ||
        hash === '#privacy' ||
        hash === '#/privacy' ||
        hash === '#privacy-policy'
      ) {
        if (path !== '/privacy' || hash) {
          window.history.replaceState(null, '', '/privacy');
        }
        matchedRoute = 'privacy';
      } else if (
        path === '/terms' ||
        path === '/terms/' ||
        hash === '#terms' ||
        hash === '#/terms' ||
        hash === '#terms-and-conditions' ||
        hash === '#terms-conditions'
      ) {
        if (path !== '/terms' || hash) {
          window.history.replaceState(null, '', '/terms');
        }
        matchedRoute = 'terms';
      } else if (path === '/unsubscribe' || path === '/unsubscribe/' || hash === '#unsubscribe' || hash === '#/unsubscribe') {
        matchedRoute = 'unsubscribe';
      } else if (
        path === '/talent-registration' ||
        path === '/talent-registration/' ||
        path === '/register-talent' ||
        path === '/register-talent/' ||
        hash === '#talent-registration' ||
        hash === '#register-talent' ||
        hash === '#/register-talent'
      ) {
        matchedRoute = 'talent-registration';
      } else if (
        path === '/talent-hub/support-zenemoo/history' ||
        path === '/talent-hub/support-zenemoo/history/' ||
        path === '/talent-hub/support-history' ||
        path === '/talent-hub/support-history/' ||
        hash === '#talent-hub/support-zenemoo/history' ||
        hash === '#/talent-hub/support-zenemoo/history' ||
        hash === '#talent-hub/support-history' ||
        hash === '#/talent-hub/support-history'
      ) {
        matchedRoute = 'talent-hub-support-history';
      } else if (
        path === '/talent-hub/support-zenemooindia' ||
        path === '/talent-hub/support-zenemooindia/' ||
        path === '/talent-hub/support-zenemoo' ||
        path === '/talent-hub/support-zenemoo/' ||
        hash === '#talent-hub/support-zenemooindia' ||
        hash === '#/talent-hub/support-zenemooindia' ||
        hash === '#talent-hub/support-zenemoo' ||
        hash === '#/talent-hub/support-zenemoo'
      ) {
        matchedRoute = 'talent-hub-support';
      } else if (
        path === '/talent-hub/dashboard' ||
        path === '/talent-hub/dashboard/' ||
        hash === '#talent-hub/dashboard' ||
        hash === '#/talent-hub/dashboard'
      ) {
        matchedRoute = 'talent-hub-dashboard';
      } else if (
        path === '/talent-hub/profile' ||
        path === '/talent-hub/profile/' ||
        hash === '#talent-hub/profile' ||
        hash === '#/talent-hub/profile'
      ) {
        matchedRoute = 'talent-hub-profile';
      } else if (
        path === '/talent-hub/opportunities' ||
        path === '/talent-hub/opportunities/' ||
        hash === '#talent-hub/opportunities' ||
        hash === '#/talent-hub/opportunities'
      ) {
        matchedRoute = 'talent-hub-opportunities';
      } else if (
        path === '/talent-hub/applications' ||
        path === '/talent-hub/applications/' ||
        hash === '#talent-hub/applications' ||
        hash === '#/talent-hub/applications'
      ) {
        matchedRoute = 'talent-hub-applications';
      } else if (
        path === '/talent-hub/referrals' ||
        path === '/talent-hub/referrals/' ||
        hash === '#talent-hub/referrals' ||
        hash === '#/talent-hub/referrals'
      ) {
        matchedRoute = 'talent-hub-referrals';
      } else if (
        path === '/talent-hub/team' ||
        path === '/talent-hub/team/' ||
        hash === '#talent-hub/team' ||
        hash === '#/talent-hub/team'
      ) {
        matchedRoute = 'talent-hub-team';
      } else if (
        path === '/talent-hub/payments' ||
        path === '/talent-hub/payments/' ||
        hash === '#talent-hub/payments' ||
        hash === '#/talent-hub/payments'
      ) {
        matchedRoute = 'talent-hub-payments';
      } else if (
        path === '/talent-hub/pools' ||
        path === '/talent-hub/pools/' ||
        hash === '#talent-hub/pools' ||
        hash === '#/talent-hub/pools'
      ) {
        matchedRoute = 'talent-hub-pools';
      } else if (
        path === '/talent-hub' ||
        path === '/talent-hub/' ||
        path.startsWith('/talent-hub/') ||
        hash === '#talent-hub' ||
        hash === '#/talent-hub' ||
        hash.startsWith('#talent-hub/') ||
        hash.startsWith('#/talent-hub/') ||
        ((path === '/' || path === '') && (
          window.location.search.includes('error=') ||
          window.location.search.includes('code=') ||
          window.location.hash.includes('access_token=') ||
          window.location.hash.includes('error=')
        ) && (!storedAuthDest || storedAuthDest.intent === 'talent-hub'))
      ) {
        matchedRoute = 'talent-hub';
      } else if (
        path === '/review' ||
        path === '/review/' ||
        path === '/reviews' ||
        path === '/reviews/' ||
        hash === '#review' ||
        hash === '#/review' ||
        hash === '#reviews' ||
        hash === '#/reviews'
      ) {
        matchedRoute = 'reviews';
      } else if (
        path === '/opportunities' ||
        path === '/projects' ||
        path === '/programs' ||
        path === '/desicrew-contributors' ||
        path === '/desicrew' ||
        hash === '#opportunities' ||
        hash === '#projects' ||
        hash === '#programs' ||
        hash === '#desicrew-contributors' ||
        hash === '#desicrew'
      ) {
        matchedRoute = 'opportunities';
      } else if (
        /^\/opportunity\/[^/]+\/(?:guide|gide)\/?$/i.test(path) ||
        /^#\/?opportunity\/[^/]+\/(?:guide|gide)\/?$/i.test(hash.split('?')[0])
      ) {
        const cleanSegment = (path.startsWith('/opportunity/') ? path : hash.replace(/^#\/?/, '/'))
          .split('?')[0]
          .replace(/^\/opportunity\//i, '')
          .replace(/\/(?:guide|gide)\/?$/i, '');
        setSelectedOpportunityId(decodeURIComponent(cleanSegment || ''));
        matchedRoute = 'opportunity-guide';
      } else if (path.startsWith('/opportunity/') || path.startsWith('/program/') || hash.startsWith('#opportunity/') || hash.startsWith('#program/')) {
        let oppId = path.startsWith('/opportunity/')
          ? path.replace('/opportunity/', '')
          : path.startsWith('/program/')
          ? path.replace('/program/', '')
          : hash.replace('#opportunity/', '').replace('#program/', '');
        oppId = (oppId || '').split('?')[0].split('#')[0].replace(/\/+$/, '');
        setSelectedOpportunityId(oppId || '');
        matchedRoute = 'opportunity-detail';
      } else if (
        path === '/project-sample' ||
        path === '/project-sample/' ||
        hash === '#project-sample' ||
        hash === '#/project-sample' ||
        path === '/ai-data' ||
        path === '/ai-data/' ||
        hash === '#ai-data' ||
        hash === '#/ai-data'
      ) {
        if (path.startsWith('/ai-data') || hash.includes('ai-data') || hash.includes('project-sample')) {
          window.history.replaceState(null, '', '/project-sample');
        }
        matchedRoute = 'ai-data';
      } else if (
        path.startsWith('/project-sample/') ||
        hash.startsWith('#project-sample/') ||
        hash.startsWith('#/project-sample/') ||
        path.startsWith('/ai-data/') ||
        hash.startsWith('#ai-data/') ||
        hash.startsWith('#/ai-data/')
      ) {
        let slug = '';
        if (path.startsWith('/project-sample/')) slug = path.replace('/project-sample/', '');
        else if (path.startsWith('/ai-data/')) slug = path.replace('/ai-data/', '');
        else if (hash.startsWith('#/project-sample/')) slug = hash.replace('#/project-sample/', '');
        else if (hash.startsWith('#project-sample/')) slug = hash.replace('#project-sample/', '');
        else if (hash.startsWith('#/ai-data/')) slug = hash.replace('#/ai-data/', '');
        else slug = hash.replace('#ai-data/', '');
        slug = slug.replace(/^\/+|\/+$/g, '');
        if (path.startsWith('/ai-data/') || hash.includes('ai-data') || hash.includes('project-sample')) {
          window.history.replaceState(null, '', slug ? `/project-sample/${slug}` : '/project-sample');
        }
        setSelectedDatasetSlug(slug || '');
        matchedRoute = slug ? 'ai-data-detail' : 'ai-data';
      } else if (
        path === '/app/android/team' ||
        path === '/app/android/team/' ||
        hash === '#app/android/team' ||
        hash === '#/app/android/team' ||
        hash === '#team-android-app' ||
        hash === '#app-team-android'
      ) {
        matchedRoute = 'app-team-android';
      } else if (
        path === '/app/android' ||
        path === '/app/android/' ||
        hash === '#app/android' ||
        hash === '#/app/android' ||
        hash === '#android-app' ||
        hash === '#app-android'
      ) {
        matchedRoute = 'app-android';
      } else if (
        path === '/app' ||
        path === '/app/' ||
        path === '/apps' ||
        path === '/apps/' ||
        path === '/download' ||
        path === '/downloads' ||
        hash === '#app' ||
        hash === '#/app' ||
        hash === '#apps' ||
        hash === '#download'
      ) {
        matchedRoute = 'app-hub';
      } else if (
        path === '/30min' ||
        path === '/30min/' ||
        path.startsWith('/30min') ||
        hash === '#30min' ||
        hash === '#/30min' ||
        hash.startsWith('#30min') ||
        hash.startsWith('#/30min')
      ) {
        matchedRoute = 'book-a-call';
      } else if (
        path === '/pay' ||
        path === '/pay/' ||
        path.startsWith('/pay/') ||
        hash === '#pay' ||
        hash === '#/pay' ||
        hash.startsWith('#pay/') ||
        hash.startsWith('#/pay/')
      ) {
        matchedRoute = 'pay';
      } else if (
        path === '/support-zenemooindia' ||
        path === '/support-zenemooindia/' ||
        hash === '#support-zenemooindia' ||
        hash === '#/support-zenemooindia' ||
        path === '/support-zenemoo' ||
        path === '/support-zenemoo/' ||
        hash === '#support-zenemoo' ||
        hash === '#/support-zenemoo'
      ) {
        if (
          path === '/support-zenemoo' ||
          path === '/support-zenemoo/' ||
          hash === '#support-zenemoo' ||
          hash === '#/support-zenemoo'
        ) {
          if (typeof window !== 'undefined' && window.history && window.history.replaceState) {
            window.history.replaceState({}, '', '/support-zenemooindia');
          }
        }
        matchedRoute = 'support-zenemoo';
      } else if (
        path.startsWith('/payment/') ||
        hash.startsWith('#payment/') ||
        hash.startsWith('#/payment/')
      ) {
        let pId = '';
        if (path.startsWith('/payment/')) {
          pId = path.replace('/payment/', '').replace(/^\//, '');
        } else if (hash.startsWith('#payment/')) {
          pId = hash.replace('#payment/', '').replace(/^\//, '');
        } else if (hash.startsWith('#/payment/')) {
          pId = hash.replace('#/payment/', '').replace(/^\//, '');
        }
        pId = (pId || '').split('?')[0].split('#')[0].replace(/\/+$/, '');
        setSelectedZenemooPaymentId(decodeURIComponent(pId || ''));
        matchedRoute = 'public-payment-receipt';
      } else if (
        path.startsWith('/receipt/verify/') ||
        path.startsWith('/receipt/') ||
        path === '/receipt' ||
        path === '/receipt/' ||
        path === '/receipt/verify' ||
        path === '/receipt/verify/' ||
        hash.startsWith('#receipt/verify/') ||
        hash.startsWith('#/receipt/verify/') ||
        hash.startsWith('#receipt/') ||
        hash.startsWith('#/receipt/') ||
        hash === '#receipt' ||
        hash === '#/receipt'
      ) {
        let rNo = '';
        if (path.startsWith('/receipt/verify/')) {
          rNo = path.replace('/receipt/verify/', '').replace(/^\//, '');
        } else if (path.startsWith('/receipt/')) {
          rNo = path.replace('/receipt/', '').replace(/^\//, '');
        } else if (hash.startsWith('#receipt/verify/')) {
          rNo = hash.replace('#receipt/verify/', '').replace(/^\//, '');
        } else if (hash.startsWith('#/receipt/verify/')) {
          rNo = hash.replace('#/receipt/verify/', '').replace(/^\//, '');
        } else if (hash.startsWith('#receipt/')) {
          rNo = hash.replace('#receipt/', '').replace(/^\//, '');
        } else if (hash.startsWith('#/receipt/')) {
          rNo = hash.replace('#/receipt/', '').replace(/^\//, '');
        }
        setSelectedReceiptNo(decodeURIComponent(rNo || ''));
        matchedRoute = 'receipt-verify';
      } else if (
        path.startsWith('/verify/application') ||
        path.startsWith('/verify-application') ||
        path.startsWith('/application/verify') ||
        hash.startsWith('#verify/application') ||
        hash.startsWith('#/verify/application') ||
        hash.startsWith('#verify-application') ||
        hash.startsWith('#/verify-application') ||
        hash.startsWith('#application/verify') ||
        hash.startsWith('#/application/verify')
      ) {
        matchedRoute = 'application-verify';
      } else if (
        path === '/sitemap' ||
        path === '/sitemap/' ||
        path === '/directory' ||
        path === '/directory/' ||
        hash === '#sitemap' ||
        hash === '#/sitemap' ||
        hash === '#directory' ||
        hash.startsWith('#sitemap')
      ) {
        matchedRoute = 'sitemap';
      } else if (
        path === '/portfolio' ||
        path === '/portfolio/' ||
        path === '/company-portfolio' ||
        path === '/company-portfolio/' ||
        hash === '#portfolio' ||
        hash === '#/portfolio' ||
        hash === '#company-portfolio' ||
        hash === '#/company-portfolio'
      ) {
        matchedRoute = 'portfolio';
      } else if (
        path === '/images' ||
        path === '/images/' ||
        path === '/image' ||
        path === '/image/' ||
        hash === '#images' ||
        hash === '#/images' ||
        hash === '#image' ||
        hash === '#/image'
      ) {
        matchedRoute = 'image-gallery';
      } else if (
        path === '/pool/history' ||
        path === '/pool/history/' ||
        hash === '#pool/history' ||
        hash === '#/pool/history'
      ) {
        matchedRoute = 'pool-history';
      } else if (
        path.startsWith('/pool/') ||
        hash.startsWith('#pool/') ||
        hash.startsWith('#/pool/')
      ) {
        let pId = '';
        if (path.startsWith('/pool/')) {
          pId = path.replace('/pool/', '').replace(/^\//, '');
        } else if (hash.startsWith('#pool/')) {
          pId = hash.replace('#pool/', '').replace(/^\//, '');
        } else if (hash.startsWith('#/pool/')) {
          pId = hash.replace('#/pool/', '').replace(/^\//, '');
        }
        pId = (pId || '').split('?')[0].split('#')[0].replace(/\/+$/, '');
        setSelectedPoolPublicId(decodeURIComponent(pId || ''));
        matchedRoute = 'pool-detail';
      } else if (
        path === '/pool' ||
        path === '/pool/' ||
        path === '/pools' ||
        path === '/pools/' ||
        hash === '#pool' ||
        hash === '#/pool' ||
        hash === '#pools' ||
        hash === '#/pools'
      ) {
        matchedRoute = 'pool';
      } else if (
        path.startsWith('/l/') ||
        path === '/l' ||
        path === '/l/' ||
        hash.startsWith('#/l/') ||
        hash.startsWith('#l/')
      ) {
        let rCode = path.startsWith('/l/')
          ? path.replace(/^\/l\//, '')
          : hash.replace(/^#\/?l\//, '');
        rCode = (rCode || '').split('?')[0].split('#')[0].replace(/\/+$/, '');
        setSelectedShortCode(rCode);
        matchedRoute = 'redirect-gateway';
      } else if (
        path === '/qr-studio' ||
        path === '/qr-studio/' ||
        hash === '#qr-studio' ||
        hash === '#/qr-studio' ||
        hash === '#qr'
      ) {
        matchedRoute = 'qr-studio';
      } else if (path === '/' || path === '' || path === '/subscribe' || path === '/subscribe/') {
        matchedRoute = 'home';
      } else {
        matchedRoute = '404';
      }

      setCurrentRoute(matchedRoute);

      // Dynamic robots noindex protection for admin, standalone email, 404, and public payment receipts
      let robotsMeta = document.querySelector('meta[name="robots"]');
      if (path === '/email' || path === '/admin' || path.startsWith('/portal') || matchedRoute === '404' || matchedRoute === 'public-payment-receipt') {
        if (!robotsMeta) {
          robotsMeta = document.createElement('meta');
          robotsMeta.setAttribute('name', 'robots');
          document.head.appendChild(robotsMeta);
        }
        robotsMeta.setAttribute('content', 'noindex, nofollow');
      } else if (robotsMeta) {
        robotsMeta.setAttribute('content', 'index, follow');
      }

      // Update document title, canonical tag & meta description for SEO indexing
      let pageTitle = 'Zenemoo — AI Data Solutions, Multilingual Speech & AI Services';
      let canonicalUrl = 'https://www.zenemoo.in/';
      let metaDescription = 'Zenemoo provides enterprise AI data solutions, multilingual speech annotation, data collection, AI training datasets, and language technology services.';

      if (matchedRoute === 'pool' || matchedRoute === 'pool-detail') {
        pageTitle = 'Talent Pools & Quick Interest Survey — Zenemoo';
        canonicalUrl = selectedPoolPublicId ? `https://www.zenemoo.in/pool/${encodeURIComponent(selectedPoolPublicId)}` : 'https://www.zenemoo.in/pool';
        metaDescription = 'Share your availability and project interest with Zenemoo in seconds to be notified for matching language and AI data opportunities.';
      } else if (matchedRoute === 'pool-history') {
        pageTitle = 'My Talent Pool Submissions — Zenemoo';
        canonicalUrl = 'https://www.zenemoo.in/pool/history';
        metaDescription = 'View and verify your historical Zenemoo Talent Pool responses and work interest submissions.';
      } else if (matchedRoute === '404') {
        pageTitle = '404 – Page Not Found | Zenemoo';
        canonicalUrl = `https://www.zenemoo.in${path}`;
        metaDescription = "The page you requested could not be found. Explore Zenemoo's AI language services, data annotation, transcription, and enterprise solutions.";
      } else if (matchedRoute === 'public-payment-receipt') {
        pageTitle = 'Zenemoo Pay — Payment Receipt';
        canonicalUrl = `https://www.zenemoo.in/payment/${encodeURIComponent(selectedZenemooPaymentId || '')}`;
        metaDescription = 'Official verified payment receipt from Zenemoo Data Solutions.';
      } else if (matchedRoute === 'receipt-verify') {
        pageTitle = 'Verified Payment Receipt — Zenemoo';
        canonicalUrl = `https://www.zenemoo.in/receipt/verify/${encodeURIComponent(selectedReceiptNo || '')}`;
        metaDescription = 'Official verified payment receipt and authenticated transaction record from Zenemoo Data Solutions.';
      } else if (matchedRoute === 'support-zenemoo' || path.includes('support-zenemoo') || hash.includes('support-zenemoo')) {
        pageTitle = 'Support Zenemoo | Build Opportunities Together';
        canonicalUrl = 'https://www.zenemoo.in/support-zenemooindia';
        metaDescription = 'Support Zenemoo’s growth as we build technology, AI data, speech and contributor-focused solutions that create more opportunities.';
      } else if (
        matchedRoute === 'ai-data' ||
        path === '/project-sample' ||
        path === '/ai-data' ||
        hash.includes('#project-sample') ||
        hash.includes('#ai-data')
      ) {
        pageTitle = 'Project Sample & Public Datasets — Zenemoo';
        canonicalUrl = 'https://www.zenemoo.in/project-sample';
        metaDescription = 'Browse Zenemoo public project samples, audio speech samples, video datasets, image annotation corpora, and benchmark data collections.';
      } else if (matchedRoute === 'reviews' || path === '/review' || hash.includes('#review')) {
        pageTitle = 'Community & Client Reviews — Zenemoo Enterprise AI';
        canonicalUrl = 'https://www.zenemoo.in/review';
        metaDescription = 'Read verified community reviews, worker feedback, partner ratings, and client testimonials about Zenemoo language data annotation services.';
      } else if (path === '/opportunities' || hash.includes('#opportunities') || matchedRoute === 'opportunities') {
        pageTitle = 'Program Opportunities & Careers — Zenemoo';
        canonicalUrl = 'https://www.zenemoo.in/opportunities';
        metaDescription = 'Explore official partner initiatives, language AI annotation campaigns, remote work opportunities, and enterprise project listings at Zenemoo.';
      } else if (path === '/team-directory' || path === '/team' || hash.includes('#team') || matchedRoute === 'team-directory') {
        pageTitle = 'Data Team Roster & Executive Directory — Zenemoo';
        canonicalUrl = 'https://www.zenemoo.in/team-directory';
        metaDescription = 'Meet Zenemoo executive team, language AI researchers, project managers, annotation leads, and enterprise language coordinators.';
      } else if (matchedRoute === 'talent-registration') {
        pageTitle = 'AI Data Talent & Partner Registration — Zenemoo';
        canonicalUrl = 'https://www.zenemoo.in/talent-registration';
        metaDescription = 'Join Zenemoo AI Data Network. Register as a native speaker, coordinator, vocalist, recording team, or vendor agency for AI projects.';
      } else if (
        matchedRoute === 'talent-hub' ||
        matchedRoute === 'talent-hub-dashboard' ||
        matchedRoute === 'talent-hub-profile' ||
        matchedRoute === 'talent-hub-opportunities' ||
        matchedRoute === 'talent-hub-applications' ||
        path.startsWith('/talent-hub')
      ) {
        if (matchedRoute === 'talent-hub' || path === '/talent-hub' || path === '/talent-hub/') {
          pageTitle = 'Login Zenemoo — Talent Hub Contributor Portal';
          canonicalUrl = 'https://www.zenemoo.in/talent-hub';
          metaDescription = 'Login to Zenemoo Talent Hub. Access your verified contributor profile, AI speech datasets, transcription tasks, project applications, and earnings.';
        } else {
          pageTitle = 'Zenemoo Talent Hub — Contributor Portal';
          canonicalUrl = `https://www.zenemoo.in${path}`;
          metaDescription = 'Access your registered Zenemoo talent profile, explore active AI data collection and annotation opportunities, and track your applications.';
        }
      } else if (path === '/terms' || hash.includes('#terms')) {
        pageTitle = 'Terms & Conditions — Zenemoo Enterprise AI';
        canonicalUrl = 'https://www.zenemoo.in/terms';
        metaDescription = 'Official Zenemoo enterprise terms of service, data annotation guidelines, candidate agreements, and usage policies.';
      } else if (path === '/privacy' || hash.includes('#privacy')) {
        pageTitle = 'Privacy Policy — Zenemoo Enterprise AI';
        canonicalUrl = 'https://www.zenemoo.in/privacy';
        metaDescription = 'Zenemoo data privacy policy, security standards, confidentiality protocols, and candidate data protection guidelines.';
      } else if (matchedRoute === 'app-hub' || path === '/app' || path === '/apps') {
        pageTitle = 'Zenemoo Apps — Official Applications';
        canonicalUrl = 'https://www.zenemoo.in/app';
        metaDescription = 'Explore official Zenemoo applications for Android and future platforms. Download trusted Zenemoo apps and stay connected with opportunities, AI services, and platform updates.';
      } else if (matchedRoute === 'app-android' || path.startsWith('/app/android')) {
        pageTitle = 'Zenemoo Android App — Official Download';
        canonicalUrl = 'https://www.zenemoo.in/app/android';
        metaDescription = 'Download the latest official Zenemoo Android application directly from Zenemoo.';
      } else if (path === '/zenemooai' || hash.includes('#zenemooai')) {
        pageTitle = 'Zenemoo AI Assistant — Multilingual AI Engine';
        canonicalUrl = 'https://www.zenemoo.in/zenemooai';
        metaDescription = 'Interact with Zenemoo AI Assistant for instant information on multilingual speech datasets, enterprise data annotation, and AI services.';
      } else if (matchedRoute === 'book-a-call' || path.startsWith('/30min') || hash.includes('30min')) {
        pageTitle = 'Book a 30-Minute Discovery Call — Zenemoo Enterprise AI Solutions';
        canonicalUrl = 'https://www.zenemoo.in/30min';
        metaDescription = 'Schedule a 30-minute discovery call with Zenemoo AI Data Solutions experts. Discuss multilingual speech annotation, audio transcription, custom AI training datasets, data collection, and language technology.';
      } else if (matchedRoute === 'sitemap' || path === '/sitemap' || path === '/directory' || hash.includes('sitemap')) {
        pageTitle = 'Zenemoo Website Directory | AI, Data Solutions, Careers & More';
        canonicalUrl = 'https://www.zenemoo.in/sitemap';
        metaDescription = 'Explore the official Zenemoo website directory for AI and data solutions, multilingual technology, scheduling, careers, applications, company information, resources, contact options, and legal pages.';
      } else if (matchedRoute === 'portfolio' || path === '/portfolio' || path === '/company-portfolio' || hash.includes('portfolio') || hash.includes('company-portfolio')) {
        pageTitle = 'Zenemoo Company Portfolio | AI Data & Language Solutions';
        canonicalUrl = 'https://www.zenemoo.in/portfolio';
        metaDescription = "Explore Zenemoo's company portfolio, including AI data services, language data solutions, transcription, data annotation, multilingual voice services, and project capabilities.";
      }

      document.title = pageTitle;

      let canonicalMeta = document.querySelector('link[rel="canonical"]');
      if (!canonicalMeta) {
        canonicalMeta = document.createElement('link');
        canonicalMeta.setAttribute('rel', 'canonical');
        document.head.appendChild(canonicalMeta);
      }
      canonicalMeta.setAttribute('href', canonicalUrl);

      let descMeta = document.querySelector('meta[name="description"]');
      if (!descMeta) {
        descMeta = document.createElement('meta');
        descMeta.setAttribute('name', 'description');
        document.head.appendChild(descMeta);
      }
      descMeta.setAttribute('content', metaDescription);

      // Dynamically update OpenGraph & Twitter tags for social previews & Google Search Rich Snippets
      const ogTitle = document.querySelector('meta[property="og:title"]');
      if (ogTitle) ogTitle.setAttribute('content', pageTitle);
      const ogDesc = document.querySelector('meta[property="og:description"]');
      if (ogDesc) ogDesc.setAttribute('content', metaDescription);
      const ogUrl = document.querySelector('meta[property="og:url"]');
      if (ogUrl) ogUrl.setAttribute('content', canonicalUrl);
      const twTitle = document.querySelector('meta[name="twitter:title"]');
      if (twTitle) twTitle.setAttribute('content', pageTitle);
      const twDesc = document.querySelector('meta[name="twitter:description"]');
      if (twDesc) twDesc.setAttribute('content', metaDescription);
      const twUrl = document.querySelector('meta[name="twitter:url"]');
      if (twUrl) twUrl.setAttribute('content', canonicalUrl);

      // Dynamically inject Schema.org JSON-LD Structured Data for Google Rank & Rich Results
      let schemaScript = document.getElementById('zenemoo-dynamic-ld-json') as HTMLScriptElement | null;
      if (!schemaScript) {
        schemaScript = document.createElement('script');
        schemaScript.id = 'zenemoo-dynamic-ld-json';
        schemaScript.type = 'application/ld+json';
        document.head.appendChild(schemaScript);
      }

      if (matchedRoute === 'portfolio' || path === '/portfolio' || path === '/company-portfolio') {
        schemaScript.text = JSON.stringify({
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'Organization',
              '@id': 'https://www.zenemoo.in/#organization',
              name: 'Zenemoo',
              legalName: 'Zenemoo',
              alternateName: 'Formerly known as QuantumCoders Data Solution',
              url: 'https://www.zenemoo.in/',
              logo: {
                '@type': 'ImageObject',
                '@id': 'https://www.zenemoo.in/#logo',
                url: 'https://www.zenemoo.in/assets/logo.png',
                contentUrl: 'https://www.zenemoo.in/assets/logo.png',
                caption: 'Zenemoo Official Logo',
                width: '512',
                height: '512',
              },
              email: 'contact@zenemoo.in',
              address: {
                '@type': 'PostalAddress',
                streetAddress: 'K. Barida, Main Road',
                addressLocality: 'Ganjam',
                addressRegion: 'Odisha',
                postalCode: '761031',
                addressCountry: 'IN',
              },
            },
            {
              '@type': 'WebSite',
              '@id': 'https://www.zenemoo.in/#website',
              url: 'https://www.zenemoo.in/',
              name: 'Zenemoo',
              publisher: {
                '@id': 'https://www.zenemoo.in/#organization',
              },
            },
            {
              '@type': 'WebPage',
              '@id': 'https://www.zenemoo.in/portfolio#webpage',
              url: 'https://www.zenemoo.in/portfolio',
              name: 'Zenemoo Company Portfolio | AI Data & Language Solutions',
              description: metaDescription,
              isPartOf: {
                '@id': 'https://www.zenemoo.in/#website',
              },
              about: {
                '@id': 'https://www.zenemoo.in/#organization',
              },
              inLanguage: 'en-US',
            },
            {
              '@type': 'BreadcrumbList',
              '@id': 'https://www.zenemoo.in/portfolio#breadcrumb',
              itemListElement: [
                {
                  '@type': 'ListItem',
                  position: 1,
                  name: 'Home',
                  item: 'https://www.zenemoo.in/',
                },
                {
                  '@type': 'ListItem',
                  position: 2,
                  name: 'Company Portfolio',
                  item: 'https://www.zenemoo.in/portfolio',
                },
              ],
            },
          ],
        });
      } else if (matchedRoute === 'book-a-call' || path.startsWith('/30min')) {
        schemaScript.text = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Service',
          name: 'Zenemoo 30-Minute AI Discovery Call',
          serviceType: 'AI Data Solutions & Multilingual Consultation',
          provider: {
            '@type': 'Organization',
            name: 'Zenemoo Data Solutions',
            url: 'https://www.zenemoo.in',
            logo: 'https://www.zenemoo.in/assets/logo.png',
            address: {
              '@type': 'PostalAddress',
              streetAddress: 'Main Road',
              addressLocality: 'K. Barida',
              addressRegion: 'Odisha',
              postalCode: '761031',
              addressCountry: 'IN',
            },
          },
          url: 'https://www.zenemoo.in/30min',
          description: metaDescription,
          potentialAction: {
            '@type': 'ReserveAction',
            target: 'https://www.zenemoo.in/30min',
            name: 'Schedule 30-Min Discovery Meeting',
          },
        });
      } else {
        schemaScript.text = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: 'Zenemoo Data Solutions',
          url: 'https://www.zenemoo.in',
          logo: 'https://www.zenemoo.in/assets/logo.png',
          description: metaDescription,
        });
      }
    };

    checkRoute();
    window.addEventListener('hashchange', checkRoute);
    window.addEventListener('popstate', checkRoute);
    return () => {
      window.removeEventListener('hashchange', checkRoute);
      window.removeEventListener('popstate', checkRoute);
    };
  }, []);

  const handleExitAdmin = () => {
    window.history.pushState(null, '', '/');
    window.location.hash = '';
    setCurrentRoute('home');
  };

  const handleBackToHome = () => {
    window.history.pushState(null, '', '/');
    window.location.hash = '';
    setCurrentRoute('home');
  };

  const handleReturnToAdminLogin = () => {
    const secretEnvRoute = ((import.meta as any).env?.VITE_ADMIN_ROUTE || '/portal/9KqvA2Nz8').replace(/^\//, '');
    window.history.pushState(null, '', `/${secretEnvRoute}`);
    setCurrentRoute('admin');
  };

  const handleSelectProgram = (id: string) => {
    setSelectedOpportunityId(id);
    window.history.pushState(null, '', `/opportunity/${id}`);
    setCurrentRoute('opportunity-detail');
  };

  if (isAppInitializing) {
    return (
      <div className="fixed inset-0 z-50 bg-[#050508] text-slate-100 flex flex-col items-center justify-center p-6 font-sans select-none">
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[320px] h-[320px] bg-cyan-500/15 rounded-full blur-[100px] pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center gap-4 text-center">
          <div className="relative h-16 w-16 rounded-full bg-gradient-to-br from-cyan-400 via-blue-500 to-purple-600 p-[2px] shadow-2xl shadow-cyan-500/40 animate-pulse">
            <img
              src={logoUrl || '/assets/logo.png'}
              alt="Zenemoo"
              className="w-full h-full object-contain rounded-full bg-white p-0.5"
            />
          </div>
          <div>
            <h1 className="text-xl font-extrabold tracking-wider font-display text-white">
              ZENEMOO
            </h1>
            <p className="text-[11px] font-mono text-cyan-400 uppercase tracking-widest mt-1">
              Checking your session...
            </p>
          </div>
          <div className="flex items-center gap-2 mt-2">
            <span className="w-2 h-2 rounded-full bg-cyan-400 animate-ping" />
            <span className="text-xs text-slate-400 font-mono">Securing workspace</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {currentRoute === 'qr-studio' ? (
        <div className="min-h-screen bg-[#030304] text-slate-200 p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto">
          <AdminQrCodeStudioTab onAddToast={(title, msg, type) => console.log(title, msg, type)} />
        </div>
      ) : currentRoute === 'admin' ? (
        <AdminDashboard onExit={handleExitAdmin} />
      ) : currentRoute === 'email' ? (
        <AdminDashboard initialTab="history" isStandaloneEmailView={true} onExit={handleExitAdmin} />
      ) : currentRoute === 'team-login' ? (
        <TeamLoginPage
          onSuccessLogin={(userData) => {
            setPortalUser(userData);
            setCurrentRoute('team-dashboard');
            window.history.pushState(null, '', '/team/dashboard');
            window.location.hash = 'team/dashboard';
          }}
          onBackToHome={handleBackToHome}
        />
      ) : currentRoute === 'team-dashboard' ? (
        <TeamDashboard
          initialUserData={portalUser}
          onLogout={() => {
            clearPortalSession();
            setPortalUser(null);
            setCurrentRoute('team-login');
            window.history.pushState(null, '', '/team-login');
            window.location.hash = 'team-login';
          }}
        />
      ) : currentRoute === 'hr-login' ? (
        <HRLoginPage
          onSuccessLogin={(userData) => {
            setPortalUser(userData);
            setCurrentRoute('hr-dashboard');
            window.history.pushState(null, '', '/hr/dashboard');
            window.location.hash = 'hr/dashboard';
          }}
          onBackToHome={handleBackToHome}
        />
      ) : currentRoute === 'hr-dashboard' ? (
        <HRDashboard
          initialUserData={portalUser}
          onLogout={() => {
            clearPortalSession();
            setPortalUser(null);
            setCurrentRoute('hr-login');
            window.history.pushState(null, '', '/hr-login');
            window.location.hash = 'hr-login';
          }}
        />
      ) : currentRoute === 'forgot-password' ? (
        <ForgotPasswordPage
          onNavigateVerify={(email, channel) => {
            setResetEmail(email);
            setResetChannel(channel);
            window.location.hash = '/forgot-password/verify';
            setCurrentRoute('forgot-password-verify');
          }}
          onReturnLogin={handleReturnToAdminLogin}
        />
      ) : currentRoute === 'forgot-password-verify' ? (
        <VerifyOtpPage
          email={resetEmail || 'mr.prem2006@gmail.com'}
          channel={resetChannel || 'telegram'}
          onNavigateReset={(otp) => {
            setVerifiedOtp(otp);
            window.location.hash = '/forgot-password/reset';
            setCurrentRoute('forgot-password-reset');
          }}
          onBackToEmail={() => {
            window.location.hash = '/forgot-password';
            setCurrentRoute('forgot-password');
          }}
        />
      ) : currentRoute === 'forgot-password-reset' ? (
        <ResetPasswordPage
          email={resetEmail || 'mr.prem2006@gmail.com'}
          otp={verifiedOtp}
          onSuccessRedirectLogin={handleReturnToAdminLogin}
        />
      ) : currentRoute === 'zenemooai' ? (
        <ZenemooAiPage onBack={handleBackToHome} />
      ) : currentRoute === 'team-directory' ? (
        <TeamDirectoryPage onBack={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'team-profile' ? (
        <TeamMemberProfilePage slug={selectedTeamSlug} onBack={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'privacy' ? (
        <PrivacyPolicyPage onBack={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'terms' ? (
        <TermsConditionsPage onBack={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'team-join' ? (
        <ZenemooTeamJoinPage />
      ) : currentRoute === 'talent-registration' ? (
        <ZenemooTalentRegistrationPage onBack={handleBackToHome} />
      ) : (
        currentRoute === 'talent-hub' ||
        currentRoute === 'talent-hub-dashboard' ||
        currentRoute === 'talent-hub-profile' ||
        currentRoute === 'talent-hub-opportunities' ||
        currentRoute === 'talent-hub-applications' ||
        currentRoute === 'talent-hub-referrals' ||
        currentRoute === 'talent-hub-team' ||
        currentRoute === 'talent-hub-payments' ||
        currentRoute === 'talent-hub-pools' ||
        currentRoute === 'talent-hub-support' ||
        currentRoute === 'talent-hub-support-history'
      ) ? (
        <ZenemooTalentHubPage
          initialSubRoute={
            currentRoute === 'talent-hub-dashboard'
              ? 'dashboard'
              : currentRoute === 'talent-hub-profile'
              ? 'profile'
              : currentRoute === 'talent-hub-opportunities'
              ? 'opportunities'
              : currentRoute === 'talent-hub-applications'
              ? 'applications'
              : currentRoute === 'talent-hub-referrals'
              ? 'referrals'
              : currentRoute === 'talent-hub-team'
              ? 'team'
              : currentRoute === 'talent-hub-payments'
              ? 'payments'
              : currentRoute === 'talent-hub-pools'
              ? 'pools'
              : currentRoute === 'talent-hub-support'
              ? 'support-zenemooindia'
              : currentRoute === 'talent-hub-support-history'
              ? 'support-history'
              : 'login'
          }
          onNavigateHome={handleBackToHome}
          onNavigateRegister={() => {
            window.history.pushState(null, '', '/talent-registration');
            window.location.hash = 'talent-registration';
            setCurrentRoute('talent-registration');
          }}
        />
      ) : currentRoute === 'opportunities' ? (
        <OpportunitiesPage
          onBack={handleBackToHome}
          onSelectProgram={handleSelectProgram}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'opportunity-guide' ? (
        <OpportunityWorkGuidePage
          opportunityId={selectedOpportunityId}
          onBackToTalentHub={() => {
            window.history.pushState(null, '', '/talent-hub/opportunities');
            setCurrentRoute('talent-hub-opportunities');
          }}
        />
      ) : currentRoute === 'opportunity-detail' ? (
        <OpportunityDetailPage
          opportunityId={selectedOpportunityId}
          onBack={() => {
            window.location.hash = 'opportunities';
            setCurrentRoute('opportunities');
          }}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'unsubscribe' ? (
        <UnsubscribePage />
      ) : currentRoute === 'reviews' ? (
        <ReviewsPage onBack={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'ai-data' ? (
        <AiDataPortfolioPage
          onBack={handleBackToHome}
          onSelectDataset={(slug) => {
            setSelectedDatasetSlug(slug);
            window.history.pushState(null, '', `/project-sample/${slug}`);
            setCurrentRoute('ai-data-detail');
          }}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'ai-data-detail' ? (
        <PublicDatasetDetailPage
          slug={selectedDatasetSlug}
          onBack={() => {
            window.history.pushState(null, '', '/project-sample');
            setCurrentRoute('ai-data');
          }}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'app-hub' ? (
        <ZenemooAppsHubPage
          onBack={handleBackToHome}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'app-android' ? (
        <ZenemooAndroidAppPage
          onBack={() => {
            window.history.pushState(null, '', '/app');
            setCurrentRoute('app-hub');
          }}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'app-team-android' ? (
        <ZenemooTeamAndroidAppPage
          onBack={() => {
            window.history.pushState(null, '', '/app');
            setCurrentRoute('app-hub');
          }}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'team-portal' ? (
        <ZenemooTeamPortalPage
          onNavigateHome={handleBackToHome}
          onNavigateForgotPassword={() => {
            window.location.hash = '/forgot-password';
            setCurrentRoute('forgot-password');
          }}
        />
      ) : currentRoute === 'book-a-call' ? (
        <ZenemooBookingPage onBackToHome={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'sitemap' ? (
        <ZenemooWebsiteDirectoryPage onBackToHome={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'support-zenemoo' ? (
        <SupportZenemooPage onBackToHome={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'pay' ? (
        <ZenemooPayPage onBackToHome={handleBackToHome} onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : currentRoute === 'receipt-verify' ? (
        <ZenemooReceiptVerifyPage
          receiptNo={selectedReceiptNo}
          onBackToHome={handleBackToHome}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'public-payment-receipt' ? (
        <PublicPaymentReceiptPage
          zenemooPaymentId={selectedZenemooPaymentId}
          onBackToHome={handleBackToHome}
        />
      ) : currentRoute === 'application-verify' ? (
        <ZenemooApplicationVerifyPage
          onBackToHome={handleBackToHome}
          onNavigateTalentHub={() => {
            window.history.pushState(null, '', '/talent-hub');
            setCurrentRoute('talent-hub');
          }}
        />
      ) : currentRoute === 'portfolio' ? (
        <ZenemooCompanyPortfolioPage />
      ) : currentRoute === 'image-gallery' ? (
        <ZenemooImageGalleryPage
          onBack={handleBackToHome}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
          onNavigateToOpportunity={(id) => {
            setSelectedOpportunityId(id);
            setCurrentRoute('opportunity-detail');
            window.history.pushState(null, '', `/opportunity/${id}`);
          }}
          onNavigateToTeam={(slug) => {
            setSelectedTeamSlug(slug);
            setCurrentRoute('team-profile');
            window.history.pushState(null, '', `/team/${slug}`);
          }}
        />
      ) : currentRoute === 'pool' || currentRoute === 'pool-detail' ? (
        <ZenemooPoolPage
          initialPublicId={currentRoute === 'pool-detail' ? selectedPoolPublicId : undefined}
          onBack={handleBackToHome}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
          onNavigateHistory={() => {
            window.history.pushState(null, '', '/pool/history');
            setCurrentRoute('pool-history');
          }}
          onNavigateTalentRegistration={() => {
            window.history.pushState(null, '', '/talent-registration');
            window.location.hash = 'talent-registration';
            setCurrentRoute('talent-registration');
          }}
        />
      ) : currentRoute === 'pool-history' ? (
        <ZenemooPoolHistoryPage
          onBack={() => {
            window.history.pushState(null, '', '/pool');
            setCurrentRoute('pool');
          }}
          onNavigatePools={() => {
            window.history.pushState(null, '', '/pool');
            setCurrentRoute('pool');
          }}
          onNavigateTalentRegistration={() => {
            window.history.pushState(null, '', '/talent-registration');
            window.location.hash = 'talent-registration';
            setCurrentRoute('talent-registration');
          }}
          onOpenAiDrawer={() => setIsAiDrawerOpen(true)}
        />
      ) : currentRoute === 'redirect-gateway' ? (
        <ZenemooRedirectGateway code={selectedShortCode} />
      ) : currentRoute === '404' ? (
        <NotFoundPage onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
      ) : (
        <div className="min-h-screen bg-[#050505] text-slate-100 relative overflow-x-hidden selection:bg-cyan-500/30 selection:text-cyan-200 transition-colors duration-300">
          {/* Interactive Mouse Spotlight */}
          <CursorSpotlight />

          {/* 3D WebGL Neural Background Canvas */}
          <ThreeNeuralBackground />

          {/* Top Social Announcement Bar (Home Page Only) */}
          <TopSocialAnnouncementBar />

          {/* Top Navbar */}
          <Navbar onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />

          {/* Main Content Sections */}
          <main className="relative z-10 pb-[calc(5.5rem+env(safe-area-inset-bottom,0px))] md:pb-0 font-sans">
            <Hero />
            <TelemetryStats />
            <Services />
            <Languages />
            <AIPlayground />
            <Architecture />
            <Partner />
            <GovernmentRecognition />
            <Team />
            <Contact />
          </main>

          {/* Mega Footer */}
          <Footer />
        </div>
      )}

      {/* Global Right-Side AI Drawer Panel (Active on all non-admin, non-pay, non-receipt, non-public-payment-receipt, non-application-verify pages) */}
      {currentRoute !== 'admin' && currentRoute !== 'pay' && currentRoute !== 'receipt-verify' && currentRoute !== 'public-payment-receipt' && currentRoute !== 'application-verify' && (
        <>
          {currentRoute !== 'zenemooai' && !currentRoute.startsWith('talent-hub') && !currentRoute.startsWith('pool') && (
            <>
              <ZenemooAiDrawer
                isOpen={isAiDrawerOpen}
                onClose={() => setIsAiDrawerOpen(false)}
              />
              <MobileBottomNav onOpenAiDrawer={() => setIsAiDrawerOpen(true)} />
            </>
          )}
          {!currentRoute.startsWith('talent-hub') && !currentRoute.startsWith('pool') && (
            <>
              <SubscribeModal />
              <ScrollProgressButton />
            </>
          )}
          <ZenemooNotificationPrompt />
          <NotificationToast />
          <ZenemooAppUpdatePrompt />
        </>
      )}

      {/* Global Zenemoo Cookie Consent & Privacy Preference System */}
      {currentRoute !== 'admin' && currentRoute !== 'public-payment-receipt' && (
        <ZenemooCookieConsent
          onNavigatePrivacy={() => {
            window.history.pushState(null, '', '/privacy');
            setCurrentRoute('privacy');
          }}
          onNavigateTerms={() => {
            window.history.pushState(null, '', '/terms');
            setCurrentRoute('terms');
          }}
        />
      )}
    </>
  );
}

export function App() {
  return (
    <TalentHubAuthProvider>
      <AppInner />
    </TalentHubAuthProvider>
  );
}

export default App;

