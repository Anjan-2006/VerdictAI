import { useState, type ReactNode } from "react";
import { NavLink } from "react-router-dom";
import { BookOpen, FilePlus2, LayoutDashboard, Menu, Moon, Sun, X } from "lucide-react";
import { useTheme } from "../../hooks/useTheme";
import { BrandLogo } from "../ui/BrandLogo";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
  { to: "/new", label: "New analysis", icon: FilePlus2, end: false },
  { to: "/library", label: "Research library", icon: BookOpen, end: false },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between px-4 py-5">
      <div>
        <NavLink
          to="/"
          onClick={() => setMobileOpen(false)}
          className="inline-flex items-center px-2 py-1"
        >
          <BrandLogo />
        </NavLink>

        <nav aria-label="Primary navigation" className="mt-7 space-y-1">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setMobileOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-[var(--radius-md)] px-3 py-2 text-sm font-medium transition-colors ${
                  isActive ? "" : "hover:bg-[var(--bg-hover)]"
                }`
              }
              style={({ isActive }) => ({
                backgroundColor: isActive ? "var(--accent-primary-soft)" : undefined,
                color: isActive ? "var(--accent-primary)" : "var(--text-secondary)",
              })}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </div>

      {/* Clean theme toggle only */}
      <div className="border-t pt-4" style={{ borderColor: "var(--border-subtle)" }}>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
          className="flex w-full items-center justify-between rounded-[var(--radius-md)] border px-3 py-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
            color: "var(--text-primary)",
          }}
        >
          <span className="flex items-center gap-2">
            {theme === "light" ? (
              <Moon className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
            ) : (
              <Sun className="h-3.5 w-3.5" style={{ color: "var(--accent-primary)" }} aria-hidden="true" />
            )}
            {theme === "light" ? "Dark mode" : "Light mode"}
          </span>
          <span style={{ color: "var(--text-muted)" }}>{theme === "light" ? "Off" : "On"}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen lg:flex" style={{ backgroundColor: "var(--bg-canvas)" }}>
      {/* Mobile top bar */}
      <header
        className="sticky top-0 z-30 flex items-center justify-between border-b px-4 py-3 lg:hidden"
        style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
      >
        <NavLink to="/" className="inline-flex items-center">
          <BrandLogo compact />
        </NavLink>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "light" ? "Switch to dark theme" : "Switch to light theme"}
            className="rounded-[var(--radius-md)] p-2"
            style={{ color: "var(--text-primary)" }}
          >
            {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            aria-expanded={mobileOpen}
            className="rounded-[var(--radius-md)] p-2"
            style={{ color: "var(--text-primary)" }}
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="fixed inset-0 bg-black/30" onClick={() => setMobileOpen(false)} aria-hidden="true" />
          <aside
            className="fixed inset-y-0 left-0 w-64 border-r shadow-lg"
            style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Desktop persistent left sidebar */}
      <aside
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:block lg:w-60 lg:border-r"
        style={{ backgroundColor: "var(--bg-subtle)", borderColor: "var(--border-subtle)" }}
      >
        {sidebarContent}
      </aside>

      {/* Main content area */}
      <main className="min-w-0 flex-1 lg:pl-60">
        <div className="mx-auto max-w-7xl px-4 py-7 sm:px-8 sm:py-9">{children}</div>
      </main>
    </div>
  );
}
