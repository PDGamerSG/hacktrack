import type { Metadata } from "next";
import { connection } from "next/server";
import { TasksView } from "@/components/tasks-view";
import { readDatabase } from "@/lib/db";
import { requestTime } from "@/lib/model";

export const metadata: Metadata = { title: "Tasks · Hacktrack" };

export default async function TasksPage({ searchParams }: { searchParams: Promise<{ hackathon?: string; status?: string; who?: string }> }) {
  await connection();
  const [db, params] = await Promise.all([readDatabase(), searchParams]);
  return (
    <section>
      <h1>Tasks</h1>
      <p className="muted lead">Everything still to do: open tickets and unfinished workflow steps, for every hackathon or just one.</p>
      <TasksView hackathons={db.hackathons} serverNow={requestTime()} initial={params} />
    </section>
  );
}
