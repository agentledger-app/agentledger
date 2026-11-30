import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signOutAction } from "@/app/auth-actions";
import { DeleteAccountPanel, IngestKeyPanel, SignOutButton } from "@/components/account-panels";
import { currentUser, DEMO_EMAIL } from "@/lib/auth";
import { ingestKeyInfo } from "@/lib/store";

export const metadata = { title: "Account" };

export default async function AccountPage() {
  const user = await currentUser();
  if (!user) redirect("/signin?next=/account");
  const key = await ingestKeyInfo();
  const head = await headers();
  const host = head.get("x-forwarded-host") || head.get("host") || "localhost:4317";
  const proto = head.get("x-forwarded-proto") || (host.startsWith("localhost") || host.startsWith("127.") ? "http" : "https");
  return (
    <>
      <div className="al-sec"><h2>Account</h2></div>
      <div className="al-block">
        <p className="al-kicker">Signed in</p>
        <p style={{ margin: "0 0 12px", fontWeight: 600 }}>{user.email}</p>
        <p className="al-note">Your prices, plans, budgets, alerts, ledger, routes, and devices are private to this account.</p>
        {user.local ? <p className="al-note">Local development workspace. Supabase Auth is not configured, so there is no sign-in.</p> : (
          <form action={signOutAction}><SignOutButton /></form>
        )}
      </div>
      <div className="al-sec"><h2>Ingest key</h2></div>
      <div className="al-block">
        <p className="al-note">POST /api/ingest accepts your session (ledger upload) or this key as <code>Authorization: Bearer …</code>. Calls sent with the key land in your ledger only.</p>
        <IngestKeyPanel hint={key?.hint ?? null} createdAt={key?.createdAt ?? null} origin={`${proto}://${host}`} />
      </div>
      <div className="al-sec"><h2>Delete account</h2></div>
      <div className="al-block">
        <DeleteAccountPanel protectedAccount={user.email.toLowerCase() === DEMO_EMAIL || user.local} />
      </div>
    </>
  );
}
