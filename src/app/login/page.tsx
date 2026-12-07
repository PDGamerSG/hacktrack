import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in · Hacktrack" };

export default function LoginPage() {
  return (
    <main className="login">
      <div className="card">
        <h1>Hacktrack</h1>
        <p className="muted">Enter the site password to see the shared hackathon list.</p>
        <LoginForm />
      </div>
    </main>
  );
}
