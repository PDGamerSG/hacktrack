"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { api } from "@/lib/client";

export function LoginForm() {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/api/login", { body: { password } });
      const next = new URLSearchParams(window.location.search).get("next");
      window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="login-form">
      <input type="password" autoFocus required placeholder="Password" aria-label="Password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <button className="button primary" disabled={busy}>
        {busy && <Loader2 className="spin" size={16} />} Sign in
      </button>
      {error && <p className="note error" role="alert">{error}</p>}
    </form>
  );
}
