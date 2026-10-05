import { ReactElement } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppProvider } from "@/context/AppContext";
import { AuthProvider, useAuth } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";
import Cockpit from "@/pages/Cockpit";
import SettingsPage from "@/pages/SettingsPage";
import CommandsPage from "@/pages/CommandsPage";
import ModesPage from "@/pages/ModesPage";
import LiveSpeechPage from "@/pages/LiveSpeechPage";
import LoginPage from "@/pages/LoginPage";
import AssistantPage from "@/pages/AssistantPage";
import { WakeWord } from "@/components/voice/WakeWord";
import { ShortcutsDialog } from "@/components/shell/ShortcutsDialog";

const Protected = ({ children }: { children: ReactElement }) => {
  const { user } = useAuth();
  if (user === null) {
    return (
      <div className="h-screen grid place-items-center bg-tone-app" data-testid="auth-loading">
        <Loader2 className="w-5 h-5 animate-spin text-slate-500" />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  return <AppProvider>{children}</AppProvider>;
};

const AppRouter = () => {
  const { user } = useAuth();
  return (
    <>
    {user && <WakeWord />}
    {user && <ShortcutsDialog />}
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/assistant" element={<AssistantPage />} />
      <Route path="/" element={<Protected><Cockpit /></Protected>} />
      <Route path="/config" element={<Protected><SettingsPage /></Protected>} />
      <Route path="/comandos" element={<Protected><CommandsPage /></Protected>} />
      <Route path="/modos" element={<Protected><ModesPage /></Protected>} />
      <Route path="/conversa" element={<Protected><LiveSpeechPage /></Protected>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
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
            </BrowserRouter>
            <Toaster theme="dark" position={TOAST_POSITION} richColors closeButton />
          </AuthProvider>
        </ThemeProvider>
      </TooltipProvider>
    </ErrorBoundary>
  );
}
