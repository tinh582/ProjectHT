import { apiFetch, clearSession } from './lib/api';
import React, { useState, useEffect, lazy, Suspense } from 'react';
import Landing from './components/Landing';
import Login from './components/Login';
import Register from './components/Register';
import ActivationPricing from './components/user/ActivationPricing';

const Dashboard = lazy(() => import('./components/user/Dashboard'));
const AdminDashboard = lazy(() => import('./components/admin/AdminDashboard'));
const StaffDashboard = lazy(() => import('./components/staff/StaffDashboard'));

const PERSISTED_VIEWS = new Set(['landing', 'dashboard', 'activation-pricing']);

function getInitialView() {
  try {
    const token = localStorage.getItem('token');
    const saved = localStorage.getItem('ht_current_view');
    if (token && saved && PERSISTED_VIEWS.has(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access errors
  }
  return 'landing';
}

export default function App() {
  const [session, setSession] = useState(null);
  const [role, setRole] = useState(null);
  const [loading, setLoading] = useState(true);
  const [currentView, setCurrentView] = useState(getInitialView);
  const [isCheckingAccess, setIsCheckingAccess] = useState(false);

  useEffect(() => {
    try {
      if (PERSISTED_VIEWS.has(currentView)) {
        localStorage.setItem('ht_current_view', currentView);
      }
    } catch {
      // Ignore storage access errors
    }
  }, [currentView]);

  useEffect(() => {
    const onExpired = () => {
      clearSession();
      setSession(null);
      setRole(null);
      // Never force redirect away from Landing page if user is browsing Landing
      setCurrentView((prev) => (prev === 'landing' ? 'landing' : 'login'));
    };
    window.addEventListener('auth-expired', onExpired);

    const verifySession = async () => {
      const token = localStorage.getItem('token');
      if (!token) {
        setCurrentView('landing');
        setLoading(false);
        return;
      }

      const savedView = getInitialView();

      try {
        // Use apiFetch so VITE_API_BASE_URL, retry, and automatic token refresh all work on Vercel
        const response = await apiFetch('/api/components/AppAuth');

        if (response.ok) {
          const data = await response.json().catch(() => ({}));
          if (data?.user) {
            const resolvedRole = data.role || localStorage.getItem('ht_role') || 'user';
            setSession({ user: data.user });
            setRole(resolvedRole);
            localStorage.setItem('user', JSON.stringify(data.user));
            localStorage.setItem('ht_role', resolvedRole);

            if (savedView === 'dashboard' || savedView === 'activation-pricing') {
              if (resolvedRole === 'admin' || resolvedRole === 'staff') {
                setCurrentView('dashboard');
              } else {
                // Verify customer subscription so dashboard gate stays accurate after reload
                try {
                  const subRes = await apiFetch(`/api/components/user/UserPayment/subscription/${data.user.id}`);
                  if (subRes.ok) {
                    const subData = await subRes.json().catch(() => ({}));
                    setCurrentView(subData.isActive ? 'dashboard' : 'activation-pricing');
                  } else {
                    setCurrentView(savedView);
                  }
                } catch {
                  setCurrentView(savedView);
                }
              }
            }
          }
        } else if (response.status === 401 || response.status === 403) {
          clearSession();
          setSession(null);
          setRole(null);
          setCurrentView((prev) => (prev === 'landing' ? 'landing' : 'login'));
        } else {
          // Transient network/503 failure: keep cached session so F5 never logs user out
          try {
            const cachedUser = JSON.parse(localStorage.getItem('user') || 'null');
            const cachedRole = localStorage.getItem('ht_role') || 'user';
            if (cachedUser) {
              setSession({ user: cachedUser });
              setRole(cachedRole);
            }
          } catch {
            // Ignore malformed cached user
          }
        }
      } catch (error) {
        console.error('Session verification failed:', error);
        try {
          const cachedUser = JSON.parse(localStorage.getItem('user') || 'null');
          const cachedRole = localStorage.getItem('ht_role') || 'user';
          if (cachedUser) {
            setSession({ user: cachedUser });
            setRole(cachedRole);
          }
        } catch {
          // Ignore malformed cached user
        }
      } finally {
        setLoading(false);
      }
    };

    verifySession();
    return () => window.removeEventListener('auth-expired', onExpired);
  }, []);

  const handleLogout = () => {
    clearSession();
    try {
      sessionStorage.clear();
    } catch {
      // Ignore storage access errors
    }
    setSession(null);
    setRole(null);
    setCurrentView('landing');
  };

  const handleLoginSuccess = async (data) => {
    setSession({ user: data.user });
    let resolvedRole = 'user';
    // fetch user role
    try {
      const authRes = await apiFetch('/api/components/AppAuth', {
        headers: { 'Authorization': `Bearer ${data.session.access_token}` }
      });
      if (authRes.ok) {
        const authData = await authRes.json();
        resolvedRole = authData.role;
        setRole(authData.role);
        localStorage.setItem('ht_role', authData.role);
      } else {
        setRole('user');
        localStorage.setItem('ht_role', 'user');
      }
    } catch {
      setRole('user');
      localStorage.setItem('ht_role', 'user');
    }

    // Staff and Admin access dashboard immediately after login
    if (resolvedRole === 'admin' || resolvedRole === 'staff') {
      setCurrentView('dashboard');
    } else {
      // Regular customer stays on landing page or proceeds to dashboard/onboarding
      setCurrentView('landing');
    }
  };

  const handleGoToDashboard = async () => {
    if (!session) {
      setCurrentView('login');
      return;
    }

    // Admin & Staff can directly access their dashboard
    if (role === 'admin' || role === 'staff') {
      setCurrentView('dashboard');
      return;
    }

    // Regular users: Gate dashboard access! Check active subscription
    setIsCheckingAccess(true);
    try {
      const response = await apiFetch(`/api/components/user/UserPayment/subscription/${session.user.id}`);
      if (response.ok) {
        const subData = await response.json();
        if (subData.isActive) {
          setCurrentView('dashboard');
        } else {
          // Block dashboard and show extra price/activation page
          setCurrentView('activation-pricing');
        }
      } else {
        setCurrentView('activation-pricing');
      }
    } catch (err) {
      console.error('Failed checking subscription access:', err);
      setCurrentView('activation-pricing');
    } finally {
      setIsCheckingAccess(false);
    }
  };

  if (loading) {
    return <div className="app-loading">Đang tải HT Parking...</div>;
  }

  if (isCheckingAccess) {
    return <div className="app-loading">Đang kiểm tra quyền truy cập Bảng điều khiển...</div>;
  }

  if (currentView === 'login') {
    return (
      <Login
        onSwitchToRegister={() => setCurrentView('register')}
        onSwitchToLanding={() => setCurrentView('landing')}
        onLoginSuccess={handleLoginSuccess}
      />
    );
  }

  if (currentView === 'register') {
    return (
      <Register
        onSwitchToLogin={() => setCurrentView('login')}
        onSwitchToLanding={() => setCurrentView('landing')}
        onRegisterSuccess={handleLoginSuccess}
      />
    );
  }

  if (currentView === 'activation-pricing') {
    return (
      <ActivationPricing
        session={session}
        onBackToLanding={() => setCurrentView('landing')}
        onUnlocked={() => setCurrentView('dashboard')}
        onLogout={handleLogout}
      />
    );
  }

  if (currentView === 'dashboard' && session) {
    return (
      <Suspense fallback={<div className="app-loading">Đang tải Bảng điều khiển...</div>}>
        {role === 'admin' ? (
          <AdminDashboard session={session} onBackToLanding={() => setCurrentView('landing')} />
        ) : role === 'staff' ? (
          <StaffDashboard session={session} onBackToLanding={() => setCurrentView('landing')} />
        ) : (
          <Dashboard session={session} onBackToLanding={() => setCurrentView('landing')} />
        )}
      </Suspense>
    );
  }

  // Default view is always Landing page!
  return (
    <Landing
      session={session}
      role={role}
      onSwitchToLogin={() => setCurrentView('login')}
      onSwitchToRegister={() => setCurrentView('register')}
      onGoToDashboard={handleGoToDashboard}
      onLogout={handleLogout}
    />
  );
}
