"use client";

import { useEffect, useState } from "react";
import { Bell, BellOff, KeyRound, Loader2, LogOut, Send } from "lucide-react";
import { api } from "@/lib/client";

interface KeyState {
  hasKey: boolean;
  keySource: "saved" | "server" | "none";
  keyHint: string;
}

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

export function SettingsPanel({ initialKey, vapidKey, deviceCount, signedIn }: { initialKey: KeyState; vapidKey: string; deviceCount: number; signedIn: boolean }) {
  const [key, setKey] = useState(initialKey);
  const [keyInput, setKeyInput] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);
  const [keyMsg, setKeyMsg] = useState("");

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

  async function saveKey(value: string) {
    setKeyBusy(true);
    setKeyMsg("");
    try {
      setKey(await api<KeyState>("/api/settings", { method: "PUT", body: { anthropicApiKey: value } }));
      setKeyInput("");
      setKeyMsg(value ? "Saved. Auto-fill now uses Claude." : "Removed.");
    } catch (e) {
      setKeyMsg((e as Error).message);
    } finally {
      setKeyBusy(false);
    }
  }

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

      <section className="card">
        <h2><KeyRound size={18} /> Claude API key</h2>
        <p className="muted">Optional. With a key, Auto-fill sends the hackathon page to Claude to read the name, start, deadline and prizes. The key is stored on the server and never shown again.</p>
        <p>
          Status:{" "}
          {key.keySource === "saved" ? `saved (${key.keyHint})` : key.keySource === "server" ? "set by the server environment" : "not set"}
        </p>
        <form
          className="url-row"
          onSubmit={(e) => {
            e.preventDefault();
            void saveKey(keyInput);
          }}
        >
          <input type="password" autoComplete="off" placeholder="sk-ant-…" value={keyInput} onChange={(e) => setKeyInput(e.target.value)} aria-label="Claude API key" />
          <button className="button primary" disabled={keyBusy || !keyInput}>Save key</button>
          {key.keySource === "saved" && (
            <button type="button" className="button ghost" onClick={() => saveKey("")} disabled={keyBusy}>Remove</button>
          )}
        </form>
        {keyMsg && <p className="note">{keyMsg}</p>}
      </section>

      {signedIn && (
        <section className="card">
          <h2><LogOut size={18} /> Session</h2>
          <button className="button secondary" onClick={signOut}>Sign out</button>
        </section>
      )}
    </div>
  );
}
