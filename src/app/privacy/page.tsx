export const metadata = { title: "Privacy" };

export default function PrivacyPage() {
  return (
    <>
      <div className="al-sec"><h2>Privacy</h2></div>
      <div className="al-block">
        <p className="al-kicker">AgentLedger</p>
        <p>AgentLedger requires an account. Everything you create (the ledger, plans, budgets, alerts, routes, and your price table) is stored against your account and is private to it: other users cannot see or change it. AgentLedger does not sell that data. A model key, if the operator sets one, is used only to split an activity description into steps. Costs are computed on the server from your price table.</p>
        <h3>Data the app can hold</h3>
        <table className="al-table">
          <thead><tr><th>Data</th><th>Why</th><th>Shared</th></tr></thead>
          <tbody>
            <tr><td>Account email and password (stored as a salted hash by Supabase Auth)</td><td>Sign-in and keeping your data private to you</td><td>No</td></tr>
            <tr><td>Session cookie</td><td>Keeps you signed in on this browser or device</td><td>No</td></tr>
            <tr><td>LLM call records you upload</td><td>Cost ledger and forecasts</td><td>No</td></tr>
            <tr><td>Plans, budgets, routes, prices</td><td>The product</td><td>No</td></tr>
            <tr><td>Ingest key hash, if you create a key</td><td>Lets your scripts send calls to your ledger</td><td>No</td></tr>
            <tr><td>Device push token, if you allow notifications</td><td>Budget alerts</td><td>Firebase or your push webhook, only when configured</td></tr>
            <tr><td>Activity text, if LLM_API_KEY is set</td><td>Step decomposition</td><td>The model provider you configured</td></tr>
          </tbody>
        </table>
        <h3>Data safety</h3>
        <p>Not sold. Not used for advertising. Not used to track you across other companies’ apps. Optional push tokens and optional model calls are the only data that leave the deployment, and only to the services you configure.</p>
        <h3>Deleting your account</h3>
        <p>Signed in, open Account and choose Delete account. Your sign-in and every record in your account are deleted at once. Steps are also at <a href="/account-deletion">/account-deletion</a>.</p>
        <p className="al-note">This page is the in-app privacy policy for store review. It is not a substitute for counsel if you ship AgentLedger to other people.</p>
      </div>
    </>
  );
}
