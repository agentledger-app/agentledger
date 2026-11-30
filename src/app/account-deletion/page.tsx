export const metadata = { title: "Delete your account" };

export default function AccountDeletionPage() {
  return (
    <>
      <div className="al-sec"><h2>Delete your AgentLedger account</h2></div>
      <div className="al-block">
        <p className="al-kicker">AgentLedger</p>
        <p>You can delete your account and all of its data from inside the app, on the web or in the Android app:</p>
        <ol>
          <li>Sign in at <a href="/signin">agentledger-app.vercel.app/signin</a> or open the app.</li>
          <li>Open <b>Account</b> (the person icon at the top, or Account in the side menu).</li>
          <li>Under <b>Delete account</b>, type DELETE and choose <b>Delete my account</b>.</li>
        </ol>
        <h3>What is deleted</h3>
        <p>Your sign-in (email and password hash) and every record in your account: plans, budgets, alerts and alert deliveries, price table, routes, LLM call records, bookmarks, push device tokens, and ingest keys. Deletion is immediate and permanent; nothing is kept in the app afterwards.</p>
        <p className="al-note">If you can no longer sign in, contact the developer through the support email on the AgentLedger store listing and ask for your account to be deleted.</p>
      </div>
    </>
  );
}
