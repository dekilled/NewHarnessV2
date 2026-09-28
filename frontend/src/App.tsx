import { BrowserRouter, Routes, Route } from "react-router-dom";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AppProvider } from "@/context/AppContext";
import Cockpit from "@/pages/Cockpit";
import SettingsPage from "@/pages/SettingsPage";

export default function App() {
  return (
    <TooltipProvider delayDuration={200}>
      <AppProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Cockpit />} />
            <Route path="/config" element={<SettingsPage />} />
          </Routes>
        </BrowserRouter>
        <Toaster theme="dark" position="bottom-right" richColors />
      </AppProvider>
    </TooltipProvider>
  );
}
