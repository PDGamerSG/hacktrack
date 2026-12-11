import { connection } from "next/server";
import { SettingsPanel } from "@/components/settings-panel";
import { CalendarEmailCard, DiscordCard, TeamCard } from "@/components/team-settings";
import { describeAi, resolveAi } from "@/lib/ai-providers";
import { passwordRequired } from "@/lib/auth";
import { readDatabase } from "@/lib/db";
import { emailConfig, recipients } from "@/lib/email";
import { calendarConfig } from "@/lib/gcal";
import { vapidPublicKey } from "@/lib/push";

export default async function SettingsPage() {
  await connection();
  const db = await readDatabase();
  const cal = calendarConfig();
  const mail = emailConfig();
  return (
    <section>
      <h1>Settings</h1>
      <div className="settings">
        <TeamCard />
        <DiscordCard initial={{ hasWebhook: Boolean(db.settings.discordWebhook), webhookHint: db.settings.discordWebhook ? `…${db.settings.discordWebhook.slice(-6)}` : "" }} />
        <CalendarEmailCard
          calendar={cal ? { configured: true, calendarId: cal.calendarId, serviceAccount: cal.account.client_email } : { configured: false }}
          email={{ configured: Boolean(mail), from: mail?.from ?? "", recipients: recipients(db.team).length }}
        />
      </div>
      <SettingsPanel
        initialAi={describeAi(resolveAi(db.settings))}
        vapidKey={vapidPublicKey()}
        deviceCount={db.subscriptions.length}
        signedIn={passwordRequired()}
      />
    </section>
  );
}
