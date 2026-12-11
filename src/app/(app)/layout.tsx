import { connection } from "next/server";
import { Nav } from "@/components/nav";
import { TeamProvider } from "@/components/team";
import { readDatabase } from "@/lib/db";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const { team } = await readDatabase();
  return (
    <TeamProvider team={team}>
      <Nav />
      <main className="page">{children}</main>
    </TeamProvider>
  );
}
