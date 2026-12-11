import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AlertTriangle, Loader2, Save } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardTitle } from "@/components/ui/card";
import { Input, PasswordInput } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

/**
 * The one shared login (there are no roles): the name shown in the app, the username and the
 * password. Any change needs the current password; the session carries on with the new details.
 */
export default function ChangePassword() {
  const { user, updateAccount } = useAuth();
  const [fullName, setFullName] = useState(user?.fullName ?? "");
  const [username, setUsername] = useState(user?.email ?? "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const name = username.trim();
  const usernameChanged = name !== (user?.email ?? "");
  const changed = usernameChanged || fullName.trim() !== (user?.fullName ?? "") || newPassword !== "";

  const problem = (): string | null => {
    if (name.length < 3 || name.length > 64 || /\s/.test(name)) return "The username must be 3 to 64 characters, with no spaces.";
    if (fullName.trim().length > 60) return "Keep the name to 60 characters or fewer.";
    if (newPassword && newPassword.length < 6) return "The new password must be at least 6 characters.";
    if (newPassword !== confirmPassword) return "The new password and its confirmation don't match.";
    if (!currentPassword) return "Enter the current password to save the changes.";
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const p = problem();
    setError(p ?? "");
    if (p) return;
    setSaving(true);
    const res = await updateAccount({ currentPassword, username: name, fullName: fullName.trim(), newPassword });
    setSaving(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    toast.success("Login details saved", {
      description: usernameChanged || newPassword ? `Next time, sign in as ${name}${newPassword ? " with the new password" : ""}.` : undefined,
    });
    setNewPassword("");
    setConfirmPassword("");
    setCurrentPassword("");
  };

  return (
    <form onSubmit={handleSubmit} className="flex w-full max-w-2xl flex-col gap-5" noValidate>
      {/* Page head */}
      <div className="ledger-head pb-3">
        <h1 className="font-headline text-headline-lg text-foreground">Login Details</h1>
        <p className="text-body-md text-muted-foreground">The username and password that open MSO on this computer</p>
      </div>

      <Card tone="navy" className="ledger-sheet overflow-hidden">
        <div className="border-b border-border px-5 py-3">
          <CardTitle className="text-foreground">One shared login</CardTitle>
          <CardDescription className="mt-0.5 text-body-sm">
            MSO has no administrator: anyone who knows these details can sign in and change every record. Keep the password to the people who
            keep the books.
          </CardDescription>
        </div>

        <div className="flex flex-col gap-4 p-5">
          <Field label="Name shown in the app" help="At the top of every page. Leave blank to show the username." htmlFor="fullName">
            <Input id="fullName" value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="e.g. MSO Treasurer" maxLength={60} disabled={saving} />
          </Field>
          <Field label="Username" help="What you type to sign in. An email address works too; capital letters don't matter." htmlFor="username">
            <Input
              id="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={64}
              disabled={saving}
              className="font-mono text-mono-sm"
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="New password" help="At least 6 characters. Leave blank to keep the current password." htmlFor="newPassword">
              <PasswordInput id="newPassword" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" disabled={saving} />
            </Field>
            <Field label="Confirm new password" help="Type the new password again." htmlFor="confirmPassword">
              <PasswordInput
                id="confirmPassword"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                disabled={saving || !newPassword}
              />
            </Field>
          </div>

          <div className="border-t border-border pt-4">
            <Field label="Current password" note="needed to save any change" htmlFor="currentPassword">
              <PasswordInput
                id="currentPassword"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                disabled={saving}
              />
            </Field>
          </div>

          {error && (
            <p role="alert" className="flex items-start gap-2 rounded-sm border border-destructive/40 bg-destructive-soft px-3 py-2 text-body-md text-destructive-soft-foreground">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
              {error}
            </p>
          )}

          <div className="flex justify-end">
            <Button type="submit" disabled={saving || !changed}>
              {saving ? <Loader2 className="animate-spin" /> : <Save />}
              {saving ? "Saving…" : "Save login details"}
            </Button>
          </div>
        </div>
      </Card>
    </form>
  );
}

/** A field with its label above it and, under it, a short help line. */
function Field({ label, note, help, htmlFor, children }: { label: string; note?: string; help?: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={htmlFor} className="text-label-lg font-semibold text-foreground">
        {label}
        {note && <span className="ml-1 font-normal text-muted-foreground">({note})</span>}
      </Label>
      {children}
      {help && <p className="text-body-sm text-muted-foreground">{help}</p>}
    </div>
  );
}
