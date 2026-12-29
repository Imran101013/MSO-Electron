import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Banknote, CalendarDays, Loader2, Moon, PieChart, PiggyBank, Sun, Users, Wallet, type LucideIcon } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/contexts/SettingsContext";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import MsoMark from "@/components/MsoMark";
import { toneClass, type Tone } from "@/lib/tones";
import { cn } from "@/lib/utils";

/** The seal on a white disc ringed in sun gold, as on the cover of the register. */
function Seal({ className, ring = "ring-2", frameClassName, style }: { className: string; ring?: string; frameClassName?: string; style?: CSSProperties }) {
  return (
    <span className={cn("inline-flex shrink-0 rounded-full bg-white p-1", ring, "ring-seal-gold", frameClassName)} style={style}>
      <MsoMark className={className} />
    </span>
  );
}

/** When a part of the page settles in (index.css .login-enter), in ms after it opens: the cover's
 *  words follow the ribbons down, and the sign-in sheet is laid beside them. */
const enterAt = (ms: number) => ({ "--enter-delay": `${ms}ms` }) as CSSProperties;

/** The parts of the register, each in its colour in the app (src/lib/tones.ts), in an order where
 *  no two neighbours look alike. They are the cover's ribbon bookmarks and its list of contents. */
const AREAS: { name: string; tone: Tone; icon: LucideIcon; ribbon: number }[] = [
  { name: "Members", tone: "sky", icon: Users, ribbon: 90 },
  { name: "Savings", tone: "emerald", icon: Wallet, ribbon: 116 },
  { name: "Meetings", tone: "violet", icon: CalendarDays, ribbon: 74 },
  { name: "Loans", tone: "teal", icon: Banknote, ribbon: 104 },
  { name: "Reserve Fund", tone: "gold", icon: PiggyBank, ribbon: 84 },
  { name: "Profit Distribution", tone: "plum", icon: PieChart, ribbon: 110 },
];

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const { login } = useAuth();
  const { settings, updateSettings } = useSettings();
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);
    const { error } = await login(username.trim(), password);
    setIsLoading(false);
    if (error) setError(error);
    else navigate("/");
  };

  // The theme as shown now (a "system" theme follows Windows), switched to the other one.
  const isDark =
    settings.theme === "dark" ||
    (settings.theme === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  const switchTheme = () => updateSettings({ theme: isDark ? "light" : "dark" });

  return (
    // Exactly one window tall, never scrolled: the cover's spacing, seal and ribbons shrink with the
    // window's height (full size from 800px tall), and in a window too short for the form only the
    // form's side scrolls.
    <div className="grid h-screen overflow-hidden bg-background md:grid-cols-2">
      {/* The register's navy cover. It is a dark surface in either theme, so `dark` gives it the
          dark theme's bright area colours, which read on navy. */}
      <section className="dark relative hidden flex-col items-center overflow-hidden bg-seal bg-[radial-gradient(120%_75%_at_50%_40%,hsl(217_44%_36%),hsl(217_52%_29.4%)_58%,hsl(218_60%_20%))] px-10 pb-[min(2.5rem,5vh)] text-center text-white md:flex lg:px-12">
        {/* Ribbon bookmarks, one per part of the register, hanging from the top edge. */}
        <div aria-hidden className="flex items-start justify-center gap-3">
          {AREAS.map((a, i) => (
            <span
              key={a.name}
              className={cn("login-ribbon bg-tone", toneClass(a.tone))}
              style={{ height: `min(${a.ribbon}px, ${a.ribbon / 8}vh)`, animationDelay: `${120 + i * 70}ms` }}
            />
          ))}
        </div>

        <div className="flex flex-1 flex-col items-center justify-center gap-[min(1.25rem,2.5vh)] py-[min(2.5rem,5vh)]">
          <Seal className="h-[min(7rem,14vh)] w-[min(7rem,14vh)]" ring="ring-[3px]" frameClassName="login-enter" style={enterAt(160)} />
          <div className="login-enter flex flex-col items-center gap-2" style={enterAt(260)}>
            <h1 className="text-balance font-headline text-headline-lg text-white lg:text-display-lg">Mogh Students Organisation</h1>
            <p className="text-body-md text-white/75">
              Savings &amp; Loan Register · Est. <span className="figure">2005</span>
            </p>
          </div>
          <span aria-hidden className="login-rule h-0.5 w-12 rounded-full bg-seal-gold" />
          <div className="login-enter flex max-w-md flex-col items-center gap-2" style={enterAt(420)}>
            <p className="text-balance font-headline text-headline-md text-white">
              Manage members, finances, and meetings, all in one place.
            </p>
            <p className="text-balance text-body-md text-white/70">
              Offline desktop ledger for MSO's monthly savings pool, member loans, reserve fund, and annual AGM profit distribution.
            </p>
          </div>
        </div>

        {/* The contents of the register, in the colours they have in the app. */}
        <ul className="login-enter flex w-full max-w-lg flex-wrap justify-center gap-2 border-t border-white/15 pt-[min(1.5rem,3vh)]" style={enterAt(520)}>
          {AREAS.map((a) => (
            <li
              key={a.name}
              className={cn(
                "flex items-center gap-1.5 rounded-sm border border-white/15 bg-white/[0.06] px-2.5 py-1 text-label-lg text-white/90",
                toneClass(a.tone),
              )}
            >
              <a.icon aria-hidden className="h-4 w-4 text-tone" />
              {a.name}
            </li>
          ))}
        </ul>
      </section>

      {/* Sign in: a ledger sheet bound in seal navy, laid out like the app's dialogs. */}
      <main className="flex overflow-y-auto p-6 sm:px-10 lg:px-12">
        <div className="m-auto flex w-full max-w-[400px] flex-col items-center gap-6">
          {/* Narrow windows: the cover is hidden, so the seal and name head the form. */}
          <div className="login-enter flex flex-col items-center gap-2 text-center md:hidden" style={enterAt(80)}>
            <Seal className="h-16 w-16" />
            <div>
              <p className="font-headline text-headline-md text-foreground">Mogh Students Organisation</p>
              <p className="text-body-sm text-muted-foreground">Savings &amp; Loan Register · Est. <span className="figure">2005</span></p>
            </div>
          </div>

          <div className="login-enter ledger-sheet w-full overflow-hidden rounded-lg border bg-card text-card-foreground" style={enterAt(200)}>
            <div className="flex flex-col items-center px-6 pt-7 text-center sm:px-8">
              <h2 className="font-headline text-headline-lg text-foreground">Welcome back</h2>
              <p className="mt-1 text-body-md text-muted-foreground">Sign in to your MSO account</p>
            </div>

            <form onSubmit={handleSubmit} className="flex flex-col gap-4 px-6 pb-7 pt-6 sm:px-8">
              <div className="flex flex-col gap-1">
                <Label htmlFor="username" className="text-label-lg font-semibold text-foreground">
                  Username
                </Label>
                <Input
                  id="username"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  autoFocus
                  placeholder="Your username or email"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  required
                  disabled={isLoading}
                  className="h-10 font-mono text-mono-sm placeholder:font-sans"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="password" className="text-label-lg font-semibold text-foreground">
                  Password
                </Label>
                <PasswordInput
                  id="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={isLoading}
                  className="h-10"
                />
              </div>

              {error && (
                <p role="alert" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive-soft px-3 py-2 text-body-md text-destructive-soft-foreground">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                  {error}
                </p>
              )}

              <Button type="submit" size="lg" className="mt-1 h-10 w-full" disabled={isLoading}>
                {isLoading ? (
                  <>
                    <Loader2 className="animate-spin" />
                    Signing in…
                  </>
                ) : (
                  "Sign in"
                )}
              </Button>
            </form>

            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-t bg-muted px-6 py-3 text-center text-body-sm text-muted-foreground">
              <span>Offline local database · No network required</span>
              <span aria-hidden className="text-border">|</span>
              <button
                type="button"
                onClick={switchTheme}
                className="inline-flex items-center gap-1 rounded-sm text-label-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {isDark ? <Sun aria-hidden className="h-3.5 w-3.5" /> : <Moon aria-hidden className="h-3.5 w-3.5" />}
                Switch theme
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
