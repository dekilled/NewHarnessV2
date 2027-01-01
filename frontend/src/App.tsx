import { lazy, ReactElement, Suspense } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppProvider } from "@/context/AppContext";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";
import LoginPage from "@/pages/LoginPage";
import { WakeWord } from "@/components/voice/WakeWord";
import { AskFirst } from "@/components/common/AskFirst";
import { ShortcutsDialog } from "@/components/shell/ShortcutsDialog";

// Each screen is its own file, loaded when it is opened: the app starts by reading only the login and
// the shell, and the assistant panel (Android) or the voice conversation don't carry the cockpit.
const Cockpit = lazy(() => import("@/pages/Cockpit"));
const SettingsPage = lazy(() => import("@/pages/SettingsPage"));
const CommandsPage = lazy(() => import("@/pages/CommandsPage"));
const ModesPage = lazy(() => import("@/pages/ModesPage"));
const LiveSpeechPage = lazy(() => import("@/pages/LiveSpeechPage"));
const AssistantPage = lazy(() => import("@/pages/AssistantPage"));

const Loading = ({ id = "page-loading" }: { id?: string }) => (
  <div className="h-screen grid place-items-center bg-tone-app" data-testid={id}>
    <Loader2 className="w-5 h-5 animate-spin text-fg-subtle" />
  </div>
);

const Protected = ({ children }: { children: ReactElement }) => {
  const { user } = useAuth();
  if (user === null) return <Loading id="auth-loading" />;
  if (!user) return <Navigate to="/login" replace />;
  return <AppProvider>{children}</AppProvider>;
};

const AppRouter = () => {
  const { user } = useAuth();
  return (
    <>
    {user && <WakeWord />}
    {user && <ShortcutsDialog />}
    <Suspense fallback={<Loading />}>
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      {/* The panel is drawn over other apps: nothing opaque while it loads. */}
      <Route path="/assistant" element={<Suspense fallback={null}><AssistantPage /></Suspense>} />
      <Route path="/" element={<Protected><Cockpit /></Protected>} />
      <Route path="/config" element={<Protected><SettingsPage /></Protected>} />
      <Route path="/comandos" element={<Protected><CommandsPage /></Protected>} />
      <Route path="/modos" element={<Protected><ModesPage /></Protected>} />
      <Route path="/conversa" element={<Protected><LiveSpeechPage /></Protected>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </Suspense>
    </>
  );
};

// On phones the bottom of the screen holds the tab bar and the terminal toggle: keep toasts away from it.
const TOAST_POSITION = window.matchMedia("(max-width: 767px)").matches ? ("top-center" as const) : ("bottom-right" as const);

export default function App() {
  return (
    <ErrorBoundary>
      <TooltipProvider delayDuration={200}>
        <ThemeProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppRouter />
              <AskFirst />
            </BrowserRouter>
            <Toaster theme="dark" position={TOAST_POSITION} richColors closeButton />
          </AuthProvider>
        </ThemeProvider>
      </TooltipProvider>
    </ErrorBoundary>
  );
}
