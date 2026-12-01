import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { ToastProvider } from "./components/ui/Toast";
import { ThemeProvider } from "./hooks/useTheme";
import { DashboardPage } from "./pages/DashboardPage";
import { NewResearchPage } from "./pages/NewResearchPage";
import { LibraryPage } from "./pages/LibraryPage";
import { ResearchProgressPage } from "./pages/ResearchProgressPage";
import { ReportPage } from "./pages/ReportPage";

export function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <ToastProvider>
          <AppShell>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/new" element={<NewResearchPage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/research/:id/progress" element={<ResearchProgressPage />} />
              <Route path="/research/:id" element={<ReportPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </AppShell>
        </ToastProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}

export default App;

