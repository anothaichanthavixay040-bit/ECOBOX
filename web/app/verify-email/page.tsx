"use client";

import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import SiteHeader from "@/app/site-header";
import { apiRequest } from "@/lib/api-request";

function VerifyEmail() {
  const search = useSearchParams();
  const token = search.get("token");
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const attemptedToken = useRef<string | null>(null);

  useEffect(() => {
    if (!token || attemptedToken.current === token) return;
    attemptedToken.current = token;
    apiRequest<{ message: string }>("/api/auth/verify-email", "POST", { token })
      .then((result) => setMessage(result.message))
      .catch((error: Error) => { setMessage(error.message); setFailed(true); });
  }, [token]);
  const missingToken = !token;
  const verificationFailed = failed || missingToken;
  const statusMessage = missingToken ? "This verification link is missing its token." : message || "Verifying your email…";

  return (
    <main className="account-shell auth-shell">
      <section className="auth-card">
        <p className="eyebrow">EMAIL VERIFICATION</p>
        <h1>{verificationFailed ? "Link not accepted" : "Almost there"}</h1>
        <p className="account-message" role="status">{statusMessage}</p>
        <Link className="auth-submit link-button" href="/login">Continue to sign in</Link>
      </section>
    </main>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="auth-page">
      <SiteHeader />
      <Suspense fallback={<main className="account-shell auth-shell"><p>Loading verification…</p></main>}>
        <VerifyEmail />
      </Suspense>
    </div>
  );
}
