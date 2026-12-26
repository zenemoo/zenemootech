import React, { useState, useEffect, useContext } from 'react';
import { AdminToastContainer } from '../AdminToastContainer';
import { TalentHubAuthProvider, TalentHubAuthContext, useTalentHubAuth } from './TalentHubAuthContext';
import { TalentHubLayout } from './TalentHubLayout';
import { TalentHubLoginPage } from './TalentHubLoginPage';
import { TalentHubDashboard } from './TalentHubDashboard';
import { TalentHubProfile } from './TalentHubProfile';
import { TalentHubOpportunities } from './TalentHubOpportunities';
import { TalentHubApplications } from './TalentHubApplications';
import { TalentHubReferrals } from './TalentHubReferrals';
import { TalentHubTeam } from './TalentHubTeam';
import { TalentHubSupport } from './TalentHubSupport';
import { TalentHubSupportHistory } from './TalentHubSupportHistory';
import { TalentHubPayments } from './TalentHubPayments';
import { TalentHubPools } from './TalentHubPools';

export type TalentHubSubRoute =
  | 'login'
  | 'dashboard'
  | 'profile'
  | 'opportunities'
  | 'applications'
  | 'referrals'
  | 'team'
  | 'payments'
  | 'pools'
  | 'support-zenemooindia'
  | 'support-history'
  | 'support-zenemoo/history';

interface ZenemooTalentHubPageProps {
  initialSubRoute?: TalentHubSubRoute;
  onNavigateHome?: () => void;
  onNavigateRegister?: () => void;
}

const TalentHubContent: React.FC<{
  currentSubRoute: TalentHubSubRoute;
  onChangeSubRoute: (route: TalentHubSubRoute) => void;
  onNavigateHome?: () => void;
  onNavigateRegister?: () => void;
}> = ({ currentSubRoute, onChangeSubRoute, onNavigateHome, onNavigateRegister }) => {
  const { session, isRegistered, isLoading } = useTalentHubAuth();

  // If authenticated and registered, but user is on the login landing page, automatically route to dashboard
  useEffect(() => {
    if (!isLoading && session && isRegistered === true && currentSubRoute === 'login') {
      onChangeSubRoute('dashboard');
    }
  }, [session, isRegistered, isLoading, currentSubRoute, onChangeSubRoute]);

  // If not authenticated or not registered, protect dashboard/profile/opps/applications/support routes
  if (!session || isRegistered !== true) {
    return (
      <TalentHubLoginPage
        onNavigateHome={onNavigateHome}
        onNavigateRegister={onNavigateRegister}
      />
    );
  }

  // Normalize subroute alias
  const normalizedRoute =
    currentSubRoute === 'support-zenemoo/history' ? 'support-history' : currentSubRoute;

  // Authenticated + Registered: Render Talent Hub Portal within Layout
  const activeTab = normalizedRoute === 'login' ? 'dashboard' : normalizedRoute;

  return (
    <TalentHubLayout
      currentTab={activeTab}
      onNavigate={(tab) => onChangeSubRoute(tab)}
      onNavigateHome={onNavigateHome}
    >
      {activeTab === 'dashboard' && (
        <TalentHubDashboard onNavigate={(tab) => onChangeSubRoute(tab)} />
      )}
      {activeTab === 'profile' && <TalentHubProfile />}
      {activeTab === 'opportunities' && <TalentHubOpportunities />}
      {activeTab === 'applications' && (
        <TalentHubApplications
          onNavigateOpportunities={() => onChangeSubRoute('opportunities')}
        />
      )}
      {activeTab === 'referrals' && (
        <TalentHubReferrals onNavigateTeam={() => onChangeSubRoute('team')} />
      )}
      {activeTab === 'team' && <TalentHubTeam />}
      {activeTab === 'payments' && <TalentHubPayments />}
      {activeTab === 'pools' && <TalentHubPools />}
      {activeTab === 'support-zenemooindia' && (
        <TalentHubSupport
          onNavigateBack={() => onChangeSubRoute('dashboard')}
          onNavigateToHistory={() => onChangeSubRoute('support-history')}
        />
      )}
      {activeTab === 'support-history' && (
        <TalentHubSupportHistory
          onNavigateBack={() => onChangeSubRoute('support-zenemooindia')}
        />
      )}
    </TalentHubLayout>
  );
};

export const ZenemooTalentHubPage: React.FC<ZenemooTalentHubPageProps> = ({
  initialSubRoute = 'login',
  onNavigateHome,
  onNavigateRegister,
}) => {
  const [subRoute, setSubRoute] = useState<TalentHubSubRoute>(initialSubRoute);

  useEffect(() => {
    setSubRoute(initialSubRoute);
  }, [initialSubRoute]);

  const handleSubRouteChange = (newRoute: TalentHubSubRoute) => {
    setSubRoute(newRoute);
    const path = newRoute === 'login' ? '/talent-hub' : `/talent-hub/${newRoute}`;
    if (typeof window !== 'undefined') {
      window.history.pushState(null, '', path);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  const existingContext = useContext(TalentHubAuthContext);

  const content = (
    <>
      <AdminToastContainer />
      <TalentHubContent
        currentSubRoute={subRoute}
        onChangeSubRoute={handleSubRouteChange}
        onNavigateHome={onNavigateHome}
        onNavigateRegister={onNavigateRegister}
      />
    </>
  );

  if (existingContext) {
    return content;
  }

  return (
    <TalentHubAuthProvider>
      {content}
    </TalentHubAuthProvider>
  );
};
