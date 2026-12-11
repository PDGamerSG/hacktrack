import { redirect } from "next/navigation";
import { connection } from "next/server";
import { passwordRequired } from "@/lib/auth";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Hacktrack" };

export default async function LoginPage() {
  await connection();
  if (!passwordRequired()) redirect("/");
  return (
    <main className="login">
      <div className="card">
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static SVG mark */}
        <img className="login-mark" src="/icon.svg" alt="" width={44} height={44} />
        <h1>Hacktrack</h1>
        <p className="muted">Enter the site password to see the shared hackathon list.</p>
        <LoginForm />
      </div>
    </main>
  );
}
