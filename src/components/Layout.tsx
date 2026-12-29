import { ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { cn } from "@/lib/utils";
import { areaTone, toneClass } from "@/lib/tones";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/contexts/SettingsContext";
import {
  LayoutDashboard, Users, Wallet, Banknote, PiggyBank, PieChart, type LucideIcon,
  FileText, Settings, LogOut, KeyRound, Sun, Moon, CalendarDays, History, Menu, Code2,
} from "lucide-react";
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarGroupLabel,
  SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider,
  useSidebar,
} from "@/components/ui/sidebar";
import MemberSearch from "@/components/MemberSearch";
import MsoMark from "@/components/MsoMark";

interface LayoutProps { children: ReactNode; }

type NavItem = { name: string; href: string; icon: LucideIcon };

// The sidebar in three groups: home; the pages where records are entered, most used first, set
// in a tinted box so they stand out (`entry`); then the pages for viewing and occasional work.
const navSections: { label: string; entry?: boolean; items: NavItem[] }[] = [
  {
    label: "",
    items: [{ name: "Dashboard", href: "/", icon: LayoutDashboard }],
  },
  {
    label: "Record entries",
    entry: true,
    items: [
      { name: "Meetings", href: "/meetings", icon: CalendarDays },
      { name: "Loans", href: "/loans", icon: Banknote },
      { name: "Members", href: "/members", icon: Users },
      { name: "Reserve Fund", href: "/reserve", icon: PiggyBank },
    ],
  },
  {
    label: "Reports & settings",
    items: [
      { name: "Profit Distribution", href: "/profit-distribution", icon: PieChart },
      { name: "Savings", href: "/savings", icon: Wallet },
      { name: "Reports", href: "/reports", icon: FileText },
      { name: "Audit Log", href: "/audit-log", icon: History },
      { name: "Settings", href: "/settings", icon: Settings },
    ],
  },
];

// A square 32px header button with a hairline (MSO Ledger).
const headerIconButton =
  "inline-flex h-8 w-8 items-center justify-center rounded-sm border border-border text-muted-foreground transition-colors duration-100 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function SidebarToggle() {
  const { toggleSidebar } = useSidebar();
  return (
    <button type="button" onClick={toggleSidebar} aria-label="Toggle sidebar" title="Toggle sidebar" className={headerIconButton}>
      <Menu className="h-[18px] w-[18px]" aria-hidden />
    </button>
  );
}

// How long a page counts as opening (index.css "Motion"): its blocks, slips and first rows come
// in by reading order meanwhile; whatever appears after that comes in at once.
const PAGE_ENTERING_MS = 1400;

/** A page's content, marked as opening for its first moments. Remounted for each page. */
function PageTurn({ children }: { children: ReactNode }) {
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    const id = window.setTimeout(() => setEntering(false), PAGE_ENTERING_MS);
    return () => window.clearTimeout(id);
  }, []);
  return (
    <div data-entering={entering ? "" : undefined} className="page-turn flex w-full min-w-0 flex-1 flex-col gap-4">
      {children}
    </div>
  );
}

export default function Layout({ children }: LayoutProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const { settings, updateSettings } = useSettings();

  const handleLogout = () => { logout(); navigate("/login"); };

  const displayName = user?.fullName || user?.email || "User";
  const dark = settings.theme === "dark";

  // The open page's colour, on <html> so its dialogs, menus and toasts (drawn outside the page)
  // share it (index.css "Colours by area").
  useEffect(() => {
    document.documentElement.dataset.tone = areaTone(location.pathname);
    return () => {
      delete document.documentElement.dataset.tone;
    };
  }, [location.pathname]);

  return (
    <SidebarProvider>
      <Sidebar className="border-r border-sidebar-border">
        {/* The brand: the seal, MSO and the organisation's name, on the header's 52px line. */}
        <SidebarHeader className="flex-row items-center gap-2 border border-l-[7px] border-tone-line border-l-seal-gold p-2 bg-sidebar-primary">
          {/* The entrance and the turning are each an animation, so each has its own element. */}
          <span className="nav-enter-brand h-16 w-16 shrink-0 rounded-full border border-sidebar-border">
            <MsoMark className="h-full w-full animate-[spin-slow_24s_linear_infinite] rounded-full motion-reduce:animate-none" />
          </span>
          <div className="nav-enter-brand min-w-0">
            <p className="truncate text-[14px] font-semibold text-seal-gold">
              MOGH STUDENTS <br></br>ORGANISATION
            </p>
            <p className="text-[11px] leading-[15px] text-white mt-1">
              Est. 2005
            </p>
          </div>
        </SidebarHeader>

        <SidebarContent className="nav-enter gap-5 p-3">
          {navSections.map((section) => (
            <SidebarGroup
              key={section.label}
              className={cn(
                "gap-1 p-0",
                section.entry &&
                  "tone-navy rounded-lg border border-seal-gold bg-muted/70 p-2",
              )}
            >
              <SidebarGroupLabel
                className={cn(
                  "h-auto rounded-none text-[11px] font-semibold uppercase leading-[15px] tracking-wider",
                  section.entry
                    ? "px-1.5 pb-1 text-primary"
                    : "px-2.5 text-muted-foreground",
                )}
              >
                {section.label}
              </SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu className="gap-1">
                  {section.items.map((item) => {
                    const isActive = location.pathname === item.href;
                    return (
                      // Each page in its own colour: its icon, its hover tint, and the open page
                      // as a solid row of the colour with white text.
                      <SidebarMenuItem
                        key={item.name}
                        className={toneClass(areaTone(item.href))}
                      >
                        <SidebarMenuButton
                          asChild
                          isActive={isActive}
                          className={cn(
                            "h-auto gap-2.5 rounded-sm py-1.5 text-[13px] leading-[18px] transition-colors duration-100",
                            section.entry
                              ? "px-2 font-semibold"
                              : "px-2.5 font-normal",
                            "text-sidebar-foreground hover:bg-tone-wash hover:text-tone-ink",
                            "data-[active=true]:bg-tone-fill data-[active=true]:font-semibold data-[active=true]:text-white",
                            "data-[active=true]:hover:bg-tone-fill data-[active=true]:hover:text-white",
                          )}
                        >
                          <Link
                            to={item.href}
                            aria-current={isActive ? "page" : undefined}
                          >
                            <item.icon
                              aria-hidden
                              className={cn(
                                "!size-[18px] shrink-0",
                                isActive ? "text-white" : "text-tone",
                              )}
                            />
                            <span>{item.name}</span>
                          </Link>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    );
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>

        {/* The developer's credit, on every screen: a navy card bound in the seal's gold, the name
            in the heading face. Navy whatever page is open, like the brand above. */}
        <SidebarFooter className="flex-row items-center gap-2 border border-l-[7px] border-tone-line border-l-seal-gold p-2 bg-sidebar-primary">
          <div>
            <p className="text-[10px] font-semibold uppercase leading-[14px] tracking-wider text-white">
              Designed &amp; Developed by
            </p>
            <p className="mt-1 min-w-0 truncate font-headline text-[14px] font-bold leading-tight text-seal-gold">
              Imran Uddin
            </p>
          </div>
        </SidebarFooter>
      </Sidebar>

      {/* min-w-0: wide content (a table with many columns) scrolls inside its own box instead of
          stretching the whole page wider than the window. */}
      <SidebarInset className="min-w-0 bg-background">
        <header className="sticky top-0 z-20 flex h-header-h shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <SidebarToggle />
            {/* The Members page has its own search over its list, so this one is left out there. */}
            {location.pathname !== "/members" && <MemberSearch />}
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              className={headerIconButton}
              onClick={() => updateSettings({ theme: dark ? "light" : "dark" })}
              title={`Switch to ${dark ? "light" : "dark"} mode`}
              aria-label={`Switch to ${dark ? "light" : "dark"} mode`}
            >
              {dark ? (
                <Sun className="h-[18px] w-[18px]" aria-hidden />
              ) : (
                <Moon className="h-[18px] w-[18px]" aria-hidden />
              )}
            </button>

            <div className="flex items-center gap-2 border-l border-border pl-2 pr-1">
              <MsoMark className="h-8 w-8 shrink-0 rounded-full" />
              <div className="hidden leading-tight sm:block">
                <p className="text-[11px] font-semibold leading-[15px] text-foreground">
                  {displayName}
                </p>
                {user?.fullName && (
                  <p className="font-mono text-xs text-muted-foreground">
                    {user.email}
                  </p>
                )}
              </div>
            </div>

            <button
              type="button"
              className={headerIconButton}
              onClick={() => navigate("/change-password")}
              title="Login details"
              aria-label="Login details"
            >
              <KeyRound className="h-[18px] w-[18px]" aria-hidden />
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border px-2.5 text-[11px] font-semibold text-foreground transition-colors duration-100 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LogOut className="h-4 w-4 text-destructive" aria-hidden />
              Logout
            </button>
          </div>
        </header>

        {/* Page content. Keyed by the page, so each page is written up afresh when it opens. */}
        <main className="flex flex-1 flex-col bg-background p-6">
          <PageTurn key={location.pathname}>{children}</PageTurn>
        </main>
      </SidebarInset>
    </SidebarProvider>
  );
}
