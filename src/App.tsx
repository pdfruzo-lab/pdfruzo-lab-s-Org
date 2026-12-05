import { AppProvider, useApp } from './context/AppContext.tsx';
import { Navbar } from './components/Navbar.tsx';
import { Footer } from './components/Footer.tsx';
import { HomePage } from './pages/HomePage.tsx';
import { ToolsDirectoryPage } from './pages/ToolsDirectoryPage.tsx';
import { ToolDetailPage } from './pages/ToolDetailPage.tsx';
import {
  LoginPage,
  SignupPage,
  ResetPasswordPage,
  AdminBootstrapPage,
} from './pages/AuthPages.tsx';
import {
  DashboardPage,
  HistoryPage,
  ProfilePage,
} from './pages/UserAreaPages.tsx';
import {
  AboutPage,
  ContactPage,
  PrivacyPage,
  TermsPage,
} from './pages/InfoPages.tsx';
import { AdminPage } from './pages/AdminPage.tsx';

function RouterView() {
  const { route, navigate } = useApp();
  const path = route.split('?')[0];

  if (path === '/' || path === '') return <HomePage />;
  if (path === '/tools') return <ToolsDirectoryPage />;
  if (path.startsWith('/tools/')) {
    const toolKey = decodeURIComponent(path.slice('/tools/'.length));
    return <ToolDetailPage toolKey={toolKey} />;
  }
  if (path === '/login') return <LoginPage />;
  if (path === '/signup') return <SignupPage />;
  if (path === '/reset-password') return <ResetPasswordPage />;
  if (path === '/admin-setup') return <AdminBootstrapPage />;
  if (path === '/dashboard') return <DashboardPage />;
  if (path === '/history') return <HistoryPage />;
  if (path === '/profile') return <ProfilePage />;
  if (path === '/about') return <AboutPage />;
  if (path === '/contact') return <ContactPage />;
  if (path === '/privacy') return <PrivacyPage />;
  if (path === '/terms') return <TermsPage />;
  if (path === '/admin') return <AdminPage />;

  return (
    <div className="mx-auto max-w-md px-4 py-20 text-center space-y-4">
      <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">
        Page Not Found
      </h1>
      <p className="text-sm text-slate-600 dark:text-slate-400">
        The requested route does not exist on PDF Ruzo.
      </p>
      <button
        type="button"
        onClick={() => navigate('/')}
        className="px-5 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold cursor-pointer"
      >
        Return Home
      </button>
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
        <Navbar />
        <main className="flex-1">
          <RouterView />
        </main>
        <Footer />
      </div>
    </AppProvider>
  );
}
