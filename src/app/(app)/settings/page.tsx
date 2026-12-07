import { connection } from "next/server";
import { SettingsPanel } from "@/components/settings-panel";
import { readDatabase } from "@/lib/db";
import { vapidPublicKey } from "@/lib/push";

export default async function SettingsPage() {
  await connection();
  const db = await readDatabase();
  const key = db.settings.anthropicApiKey;
  return (
    <section>
      <h1>Settings</h1>
      <SettingsPanel
        initialKey={{
          hasKey: Boolean(key || process.env.ANTHROPIC_API_KEY),
          keySource: key ? "saved" : process.env.ANTHROPIC_API_KEY ? "server" : "none",
          keyHint: key ? `…${key.slice(-4)}` : "",
        }}
        vapidKey={vapidPublicKey()}
        deviceCount={db.subscriptions.length}
      />
    </section>
  );
}
