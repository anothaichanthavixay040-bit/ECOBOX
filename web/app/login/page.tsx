"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import SiteHeader from "@/app/site-header";
import { apiRequest } from "@/lib/api-request";

type Role = "user" | "collector";
type LoginResponse = { email: string; role: Role };
type RegistrationResponse = { message: string; verification_url?: string };

export default function LoginPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [role, setRole] = useState<Role>("user");
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState("");
  const [verificationUrl, setVerificationUrl] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    setVerificationUrl("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    try {
      if (mode === "register") {
        const result = await apiRequest<RegistrationResponse>("/api/auth/register", "POST", { email, password, role });
        setMessage(result.message);
        setVerificationUrl(result.verification_url ?? "");
      } else {
        const result = await apiRequest<LoginResponse>("/api/auth/login", "POST", { email, password });
        window.location.assign(result.role === "collector" ? "/collector" : "/account");
      }
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function resendVerification() {
    setBusy(true);
    try {
      const result = await apiRequest<RegistrationResponse>("/api/auth/resend-verification", "POST", { email });
      setMessage("If that account still needs verification, we sent a fresh link.");
      setVerificationUrl(result.verification_url ?? "");
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <SiteHeader />
      <main className="account-shell auth-shell">
        <section className="auth-card">
        <p className="eyebrow">WELCOME TO ECOBOX</p>
        <h1>{mode === "login" ? "Good to see you" : "Create your account"}</h1>
        <p className="auth-intro">
          {mode === "login"
            ? "Sign in to see your points or continue to your collector workspace."
            : "Your email must be verified. Collector accounts also need staff approval."}
        </p>
        <div className="auth-tabs" role="tablist" aria-label="Account action">
          <button type="button" role="tab" aria-selected={mode === "login"} onClick={() => { setMode("login"); setMessage(""); }}>
            Sign in
          </button>
          <button type="button" role="tab" aria-selected={mode === "register"} onClick={() => { setMode("register"); setMessage(""); }}>
            Create account
          </button>
        </div>
        <form className="auth-form" onSubmit={submit}>
          <label>Email address
            <input name="email" type="email" autoComplete="email" required maxLength={254}
              value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label>Password
            <input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"}
              required minLength={mode === "register" ? 10 : 1} maxLength={128} />
            {mode === "register" && <span className="field-hint">Use at least 10 characters.</span>}
          </label>
          {mode === "register" && (
            <label>Account type
              <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
                <option value="user">Recycling member</option>
                <option value="collector">Waste collector</option>
              </select>
            </label>
          )}
          <button className="auth-submit" disabled={busy}>
            {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>
        {message && <p className="account-message" role="status">{message}</p>}
        {verificationUrl && <p><Link className="verification-link" href={verificationUrl}>Verify your email</Link></p>}
        {mode === "login" && /verify your email/i.test(message) && (
          <button className="text-button" type="button" onClick={resendVerification} disabled={busy}>Resend verification email</button>
        )}
        {mode === "login" && /waiting for staff approval/i.test(message) && (
          <p className="field-hint">Your email is verified. Staff will approve your collector access before you can sign in.</p>
        )}
        </section>
        <p className="auth-footer"><Link href="/">Back to stations and sorting guide</Link></p>
      </main>
    </div>
  );
}
