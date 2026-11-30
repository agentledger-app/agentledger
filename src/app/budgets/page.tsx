import { saveBudgetAction, testAlertAction } from "@/app/actions";
import { usd } from "@/lib/format";
import { listAlerts, listBudgets, listDeliveries, workflows } from "@/lib/store";

export const metadata = { title: "Budgets" };

const LADDER = ["lower_reasoning", "lower_tier", "batch", "pause"] as const;

export default async function BudgetsPage() {
  const budgets = await listBudgets();
  const alerts = await listAlerts();
  const deliveries = await listDeliveries();
  const flows = await workflows();
  return (
    <>
      <div className="al-sec"><h2>Budgets and alerts</h2></div>
      <div className="al-feed single">
        {budgets.map((budget) => {
          const level = budget.ratio >= 1 ? "high" : budget.ratio >= 0.8 ? "medium" : "low";
          return (
            <article className="al-card" key={budget.id}>
              <div className="al-title-row">
                <h3>{budget.name}</h3>
                <span className={`al-tag ${level}`}>{Math.round(budget.ratio * 100)}%</span>
              </div>
              <p className="sum">{budget.scope} · {budget.scopeId}. Spent {usd(budget.spend)} of {usd(budget.amount)}. Projects {usd(budget.projected)} by month end.</p>
              {budget.estimate ? (
                <div data-testid="budget-estimate">
                  <p className="al-note">
                    <strong>Recommended from the plan: {usd(budget.estimate.recommended)}</strong> a month (tokens + media + paid tools, p90 {usd(budget.estimate.monthly.p90)} × {budget.estimate.contingency}; p50 {usd(budget.estimate.monthly.p50)}).
                    {Math.abs(budget.amount - budget.estimate.recommended) > 0.5 ? ` Your amount ${usd(budget.amount)} is ${budget.amount < budget.estimate.recommended ? "below" : "above"} it.` : ""}
                  </p>
                  <p className="al-note">Split per month p50 / p90: {budget.estimate.split.map((row) => `${row.label} ${usd(row.monthly.p50)} / ${usd(row.monthly.p90)}`).join("; ")}.</p>
                  <p className="al-note">Spent so far: tokens {usd(budget.spendSplit.tokens)}{budget.spendSplit.measuredMedia > 0 ? `, media recorded ${usd(budget.spendSplit.measuredMedia)}` : ""}{budget.spendSplit.estimatedMedia > 0 ? `, media estimated from plan ${usd(budget.spendSplit.estimatedMedia)} (${budget.spendSplit.estimatedMeters.join(", ")})` : ""}.</p>
                </div>
              ) : null}
              <div className={budget.ratio >= 0.8 ? "al-bar warn" : "al-bar"} style={{ marginTop: 10 }}>
                <span style={{ width: `${Math.min(100, budget.ratio * 100)}%` }} />
              </div>
              <div className="al-meta">
                <span className="al-tag">Degrade {budget.activeDegrade.replaceAll("_", " ")}</span>
                {budget.email ? <span className="al-tag">{budget.email}</span> : null}
                {budget.webhookUrl ? <span className="al-tag">Webhook</span> : null}
              </div>
              <form action={testAlertAction} style={{ marginTop: 8 }}>
                <input type="hidden" name="id" value={budget.id} />
                <button className="al-share" type="submit">Send test alert</button>
              </form>
            </article>
          );
        })}
      </div>
      <div className="al-block">
        <h3>New budget</h3>
        <form className="al-form" action={saveBudgetAction}>
          <div className="al-grid-2">
            <label>Name<input name="name" required placeholder="Support team" /></label>
            <label>Amount USD<input name="amount" type="number" min="0" step="1" required /></label>
            <label>
              Scope
              <select name="scope" defaultValue="workflow">
                <option value="workflow">Workflow</option>
                <option value="team">Team</option>
              </select>
            </label>
            <label>
              Scope id
              <input name="scopeId" list="scopes" required placeholder="wf_support or Support" />
              <datalist id="scopes">
                {flows.map((flow) => <option key={flow.id} value={flow.id}>{flow.name}</option>)}
                <option value="Policy" />
                <option value="Finance" />
                <option value="Support" />
              </datalist>
            </label>
            <label>Webhook<input name="webhook" placeholder="https://hooks.example.com/token" /></label>
            <label>Email hook<input name="email" type="email" placeholder="ops@example.com" /></label>
          </div>
          <label style={{ gridTemplateColumns: "auto 1fr", alignItems: "center" }}>
            <input type="checkbox" name="enabled" defaultChecked /> Auto-degrade
          </label>
          <div className="al-grid-2">
            <Ladder name="at50" label="At 50%" defaultValue="lower_reasoning" />
            <Ladder name="at80" label="At 80%" defaultValue="lower_tier" />
            <Ladder name="at100" label="At 100%" defaultValue="batch" />
          </div>
          <button className="al-btn" type="submit">Save budget</button>
        </form>
        <p className="al-note">Alerts fire in the app at 50, 80, and 100%. A webhook is POSTed when the URL is set. Email is queued as the same JSON payload. There is no SMTP server in this app. If projected month-end spend is more than 10% over budget and the budget is already exhausted, degrade moves to pause.</p>
      </div>
      <div className="al-block">
        <h3>In-app alerts</h3>
        {alerts.length === 0 ? <p>No thresholds crossed.</p> : alerts.map((alert) => (
          <p key={alert.id}><span className={`al-tag ${alert.level >= 100 ? "high" : alert.level >= 80 ? "medium" : "low"}`}>{alert.level || "test"}%</span> {alert.message}</p>
        ))}
      </div>
      <div className="al-block">
        <h3>Webhook and email outbox</h3>
        {deliveries.length === 0 ? <p>Nothing queued yet.</p> : deliveries.map((item) => (
          <details key={item.id} style={{ marginBottom: 8 }}>
            <summary>{item.channel} → {item.target} · {item.status}</summary>
            <p className="al-note">{item.detail}</p>
            <pre className="al-pre">{item.payload}</pre>
          </details>
        ))}
      </div>
    </>
  );
}

function Ladder({ name, label, defaultValue }: { name: string; label: string; defaultValue: string }) {
  return (
    <label>
      {label}
      <select name={name} defaultValue={defaultValue}>
        {LADDER.map((step) => <option key={step} value={step}>{step.replaceAll("_", " ")}</option>)}
      </select>
    </label>
  );
}
