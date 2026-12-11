"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, KeyRound, Loader2, LogOut, PlugZap, Send } from "lucide-react";
import { AI_PROVIDERS, PROVIDER_INFO, type AiProvider, type AiStatus } from "@/lib/ai-providers";
import { api } from "@/lib/client";


function base64UrlToBytes(value: string) {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function deviceLabel() {
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Mac/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

export function SettingsPanel({ initialAi, vapidKey, deviceCount, signedIn }: { initialAi: AiStatus; vapidKey: string; deviceCount: number; signedIn: boolean }) {
  const [support, setSupport] = useState<"checking" | "ok" | "unsupported" | "ios-install">("checking");
  const [endpoint, setEndpoint] = useState("");
  const [pushBusy, setPushBusy] = useState(false);
  const [pushMsg, setPushMsg] = useState("");

  useEffect(() => {
    (async () => {
      const ios = /iPhone|iPad/.test(navigator.userAgent);
      const standalone = matchMedia("(display-mode: standalone)").matches;
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
        setSupport(ios && !standalone ? "ios-install" : "unsupported");
        return;
      }
      setSupport("ok");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      if (sub) setEndpoint(sub.endpoint);
    })().catch(() => setSupport("unsupported"));
  }, []);

  async function enablePush() {
    setPushBusy(true);
    setPushMsg("");
    try {
      if (!vapidKey) throw new Error("Push keys are not configured on the server.");
      const permission = await Notification.requestPermission();
      if (permission !== "granted") throw new Error("Notifications are blocked. Allow them in the browser's site settings.");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(vapidKey) }));
      await api("/api/push", { body: { subscription: sub.toJSON(), label: deviceLabel() } });
      setEndpoint(sub.endpoint);
      await api("/api/push/test", { body: { endpoint: sub.endpoint } }).catch(() => undefined);
      setPushMsg("Notifications are on for this device. A test notification was sent.");
    } catch (e) {
      setPushMsg((e as Error).message);
    } finally {
      setPushBusy(false);
    }
  }

  async function disablePush() {
    setPushBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      await api("/api/push", { method: "DELETE", body: { endpoint: sub?.endpoint ?? endpoint } });
      await sub?.unsubscribe();
      setEndpoint("");
      setPushMsg("Notifications are off for this device.");
    } catch (e) {
      setPushMsg((e as Error).message);
    } finally {
      setPushBusy(false);
    }
  }

  async function test() {
    setPushBusy(true);
    try {
      await api("/api/push/test", { body: { endpoint } });
      setPushMsg("Test notification sent.");
    } catch (e) {
      setPushMsg((e as Error).message);
    } finally {
      setPushBusy(false);
    }
  }

  async function signOut() {
    await api("/api/login", { method: "DELETE" });
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.href = "/login";
  }

  return (
    <div className="settings">
      <section className="card">
        <h2><Bell size={18} /> Notifications</h2>
        <p className="muted">
          Each hackathon has its own reminder interval (every 1, 2, 3 or 7 days, or off), plus a daily reminder in the last 24 hours.
          You also get a notification when new hackathons appear on Devpost, WeMakeDevs and the other sites. Reminders go out once a day.
        </p>
        {support === "checking" && <p className="muted">Checking this browser…</p>}
        {support === "unsupported" && <p className="note warn">This browser cannot receive push notifications.</p>}
        {support === "ios-install" && (
          <p className="note warn">On iPhone or iPad, first tap Share → Add to Home Screen, then open Hacktrack from the home screen and turn on notifications here.</p>
        )}
        {support === "ok" && (
          <div className="row-actions">
            {endpoint ? (
              <>
                <span className="tag done">On for this device</span>
                <button className="button secondary" onClick={test} disabled={pushBusy}><Send size={16} /> Send test</button>
                <button className="button ghost" onClick={disablePush} disabled={pushBusy}><BellOff size={16} /> Turn off</button>
              </>
            ) : (
              <button className="button primary" onClick={enablePush} disabled={pushBusy}>
                {pushBusy ? <Loader2 className="spin" size={16} /> : <Bell size={16} />} Turn on notifications on this device
              </button>
            )}
          </div>
        )}
        {pushMsg && <p className="note">{pushMsg}</p>}
        <p className="muted small">{deviceCount} device{deviceCount === 1 ? "" : "s"} subscribed in total.</p>
      </section>

      <AiCard initial={initialAi} />
      {signedIn && (
        <section className="card">
          <h2><LogOut size={18} /> Session</h2>
          <button className="button secondary" onClick={signOut}>Sign out</button>
        </section>
      )}
    </div>
  );
}

/** Which AI service reads hackathon pages: Claude, ChatGPT, Gemini, Azure, Bedrock, AI Gateway or any OpenAI-compatible API. */
function AiCard({ initial }: { initial: AiStatus }) {
  const [status, setStatus] = useState(initial);
  const [provider, setProvider] = useState<AiProvider>(initial.provider);
  const [form, setForm] = useState({ apiKey: "", secretKey: "", model: initial.source === "saved" ? initial.model : "", endpoint: initial.endpoint, region: initial.region || "us-east-1" });
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const info = PROVIDER_INFO[provider];
  // The saved key can be kept when only the model or endpoint changes.
  const keepsKey = status.source === "saved" && status.provider === provider;
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });

  async function call(key: string, request: () => Promise<string>) {
    setBusy(key);
    setMsg(null);
    try {
      setMsg({ kind: "ok", text: await request() });
    } catch (e) {
      setMsg({ kind: "error", text: (e as Error).message });
    } finally {
      setBusy("");
    }
  }

  const save = () =>
    call("save", async () => {
      const next = await api<AiStatus>("/api/settings", { method: "PUT", body: { ai: { provider, ...form } } });
      setStatus(next);
      setForm((f) => ({ ...f, apiKey: "", secretKey: "" }));
      return `Saved. Auto-fill and “Read the rules” now use ${next.label} (${next.model}). Press Test to check it.`;
    });

  return (
    <section className="card">
      <h2>
        <KeyRound size={18} /> AI for auto-fill
      </h2>
      <p className="muted">
        Optional. With an AI service set up, Auto-fill sends the hackathon page to it to read the name, start, deadline and prizes, and “Read the rules” fills the submission plan. Keys are stored on the server and never shown again.
      </p>
      <p>
        Status:{" "}
        {status.configured ? (
          <>
            {status.label}, {status.model}
            {status.source === "saved" ? ` (key ${status.keyHint})` : " (set by the server environment)"}
          </>
        ) : (
          "not set"
        )}
      </p>
      <form
        className="ai-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label>
          <span>Service</span>
          <select value={provider} onChange={(e) => setProvider(e.target.value as AiProvider)}>
            {AI_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_INFO[p].label}
              </option>
            ))}
          </select>
        </label>
        <p className="muted small">
          {info.help}
          {info.keyUrl && (
            <>
              {" "}
              <a href={info.keyUrl} target="_blank" rel="noreferrer">
                Get a key
              </a>
            </>
          )}
        </p>
        <label>
          <span>{info.keyLabel}</span>
          <input type="password" autoComplete="off" placeholder={keepsKey ? "Leave empty to keep the saved key" : info.keyPlaceholder} value={form.apiKey} onChange={set("apiKey")} />
        </label>
        {info.secret && (
          <label>
            <span>Secret access key (only with an access key ID)</span>
            <input type="password" autoComplete="off" placeholder={keepsKey && status.iamKeys ? "Leave empty to keep the saved secret" : "Leave empty when using a Bedrock API key"} value={form.secretKey} onChange={set("secretKey")} />
          </label>
        )}
        {info.endpoint && (
          <label>
            <span>{info.endpoint.label}</span>
            <input autoComplete="off" placeholder={info.endpoint.placeholder} value={form.endpoint} onChange={set("endpoint")} />
          </label>
        )}
        {info.region && (
          <label>
            <span>AWS region</span>
            <input autoComplete="off" placeholder="us-east-1" value={form.region} onChange={set("region")} />
          </label>
        )}
        <label>
          <span>
            {info.modelLabel}
            {info.defaultModel ? " (optional)" : ""}
          </span>
          <input autoComplete="off" placeholder={info.defaultModel ? `Default: ${info.defaultModel}` : info.modelPlaceholder} value={form.model} onChange={set("model")} />
        </label>
        <div className="row-actions">
          <button className="button primary" disabled={busy === "save" || (!form.apiKey && !keepsKey)}>
            {busy === "save" ? <Loader2 className="spin" size={16} /> : null} Save
          </button>
          {status.configured && (
            <button
              type="button"
              className="button secondary"
              disabled={busy === "test"}
              onClick={() =>
                call("test", async () => {
                  const r = await api<{ label: string; model: string; ms: number }>("/api/settings/ai", { method: "POST" });
                  return `Working: ${r.label} (${r.model}) answered in ${(r.ms / 1000).toFixed(1)} s.`;
                })
              }
            >
              {busy === "test" ? <Loader2 className="spin" size={16} /> : <PlugZap size={16} />} Test
            </button>
          )}
          {status.source === "saved" && (
            <button
              type="button"
              className="button ghost"
              disabled={busy === "remove"}
              onClick={() =>
                call("remove", async () => {
                  setStatus(await api<AiStatus>("/api/settings", { method: "PUT", body: { ai: null } }));
                  return "Removed.";
                })
              }
            >
              Remove
            </button>
          )}
        </div>
      </form>
      {msg && <p className={`note${msg.kind === "error" ? " error" : ""}`}>{msg.text}</p>}
    </section>
  );
}
