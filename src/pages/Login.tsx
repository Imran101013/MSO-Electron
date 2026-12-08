import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useSettings } from "@/contexts/SettingsContext";
import { Button } from "@/components/ui/button";
import { Input, PasswordInput } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import MsoMark from "@/components/MsoMark";

/** The seal on a white disc ringed in sun gold, as on the cover of the register. */
function Seal({ size }: { size: "sm" | "lg" }) {
  return (
    <span className="inline-flex shrink-0 rounded-full bg-white p-0.5 ring-2 ring-seal-gold">
      <MsoMark className={size === "lg" ? "h-14 w-14" : "h-11 w-11"} />
    </span>
  );
}

export default function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const { login } = useAuth();
  const { updateSettings } = useSettings();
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
  const switchTheme = () => {
    const dark = document.documentElement.classList.contains("dark");
    updateSettings({ theme: dark ? "light" : "dark" });
  };

  return (
    <div className="grid min-h-screen bg-background md:grid-cols-2">
      {/* The register's navy cover */}
      <section className="hidden flex-col justify-between gap-10 bg-seal p-10 text-white md:flex lg:p-12">
        <div className="flex items-center gap-3">
          <Seal size="lg" />
          <div>
            <p className="font-headline text-headline-md text-white">Mogh Students Organisation</p>
            <p className="text-body-md text-white/80">Savings &amp; Loan Register · Est. <span className="figure">2008</span></p>
          </div>
        </div>

        <div className="flex max-w-md flex-col gap-4">
          <h1 className="font-display text-display-lg text-white">Manage members, finances, and meetings, all in one place.</h1>
          <p className="text-body-md text-white/80">
            Offline desktop ledger for MSO's monthly savings pool, member loans, reserve fund, and annual AGM profit distribution.
          </p>
        </div>

        <div className="grid grid-cols-4 gap-3 border-t border-white/20 pt-6">
          {["Members", "Budget", "Loans", "Meetings"].map((item) => (
            <div key={item} className="text-label-lg text-white/90">
              {item}
            </div>
          ))}
        </div>
      </section>

      {/* Sign in */}
      <main className="flex items-center justify-center bg-card p-8 dark:bg-background lg:p-12">
        <div className="flex w-full max-w-sm flex-col gap-6">
          {/* Narrow windows: the cover is hidden, so the seal and name head the form. */}
          <div className="flex items-center gap-3 md:hidden">
            <Seal size="sm" />
            <div>
              <p className="font-headline text-title-md text-foreground">Mogh Students Organisation</p>
              <p className="text-body-sm text-muted-foreground">Savings &amp; Loan Register</p>
            </div>
          </div>

          <div>
            <h2 className="font-headline text-headline-lg text-foreground">Welcome back</h2>
            <p className="mt-1 text-body-md text-muted-foreground">Sign in to your MSO account</p>
          </div>

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
                placeholder="Your username or email"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                disabled={isLoading}
                className="h-9 font-mono text-mono-sm placeholder:font-sans"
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
                className="h-9"
              />
            </div>

            {error && (
              <p role="alert" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive-soft px-3 py-2 text-body-md text-destructive-soft-foreground">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                {error}
              </p>
            )}

            <Button type="submit" size="lg" className="w-full" disabled={isLoading}>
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

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-body-sm text-muted-foreground">
            <span>Offline local database · No network required</span>
            <button type="button" onClick={switchTheme} className="text-label-sm text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Switch theme
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
