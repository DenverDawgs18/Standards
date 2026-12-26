import { useState } from "react";
import { login, logout, register, type User } from "../account";

/** Sign in / create account, for per-person access to shared projects. */
export function AccountMenu({ user, onChange }: { user: User | null; onChange: (u: User | null) => void }) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"in" | "up">("in");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      onChange(mode === "in" ? await login(username, password) : await register(username, password, displayName));
      setPassword("");
      setOpen(false);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (user)
    return (
      <div className="account">
        <span className="small muted" title={`Signed in as ${user.username}`}>
          {user.displayName}
        </span>
        <button
          className="btn small ghost"
          onClick={async () => {
            await logout().catch(() => {});
            onChange(null);
          }}
        >
          Sign out
        </button>
      </div>
    );
  return (
    <div className="account">
      <button className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>
        Sign in
      </button>
      {open && (
        <form className="card account-pop" onSubmit={submit} aria-label={mode === "in" ? "Sign in" : "Create account"}>
          <p className="small muted">An account lets project owners give you access by name instead of an edit link.</p>
          <label className="field">
            Username
            <input autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={32} />
          </label>
          {mode === "up" && (
            <label className="field">
              Name shown on comments
              <input autoComplete="name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} maxLength={60} />
            </label>
          )}
          <label className="field">
            Password{mode === "up" ? " (10+ characters)" : ""}
            <input type="password" autoComplete={mode === "in" ? "current-password" : "new-password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={mode === "up" ? 10 : 1} />
          </label>
          {err && <p className="error small">{err}</p>}
          <div className="row">
            <button className="btn primary" type="submit" disabled={busy}>
              {mode === "in" ? "Sign in" : "Create account"}
            </button>
            <button type="button" className="btn ghost small" onClick={() => setMode(mode === "in" ? "up" : "in")}>
              {mode === "in" ? "Create an account" : "I have an account"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
