import { AuthForm } from "@/components/auth-form";
import { authEnabled } from "@/lib/auth";
import { authErrorMessage } from "@/lib/auth-flow";
import { safeNext } from "@/lib/supabase/config";

export const metadata = { title: "Sign in" };

type Query = { next?: string; mode?: string; signedout?: string; deleted?: string; error?: string; email?: string };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Query> }) {
  const query = await searchParams;
  const enabled = authEnabled();
  return (
    <div className="al-auth-wrap">
      <div className="al-hero" style={{ paddingTop: 28 }}>
        <div>
          <p className="al-kicker">AgentLedger</p>
          <h1>See, predict, and <em>cut</em> agent token spend.</h1>
          <p>Sign in to your workspace. Each account has its own price table, plans, budgets, ledger, and routes.</p>
        </div>
      </div>
      <div className="al-block">
        {query.signedout ? <p className="al-note" role="status">You are signed out.</p> : null}
        {query.deleted ? <p className="al-note" role="status">Your account and its data were deleted.</p> : null}
        {!enabled ? <p className="al-error">Sign-in is not configured on this server (local development uses a single local workspace).</p> : null}
        <AuthForm
          next={safeNext(query.next)} initialMode={query.mode === "signup" ? "signup" : "signin"} enabled={enabled}
          error={authErrorMessage(query.error)}
          email={typeof query.email === "string" ? query.email.slice(0, 254) : undefined}
        />
      </div>
      <div className="al-links" style={{ padding: "8px 20px 24px" }}>
        <a href="/privacy">Privacy</a>
        <a href="/account-deletion">Delete an account</a>
      </div>
    </div>
  );
}
