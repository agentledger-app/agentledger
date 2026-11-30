import { scoreOpportunity } from "@/app/actions";
import { months, usd } from "@/lib/format";
import { listPlans } from "@/lib/store";

export const metadata = { title: "Opportunities" };

export default async function OpportunitiesPage() {
  const plans = (await listPlans()).filter((item) => item.plan.roi.ready);
  return (
    <>
      <div className="al-sec"><h2>Opportunity assessor</h2></div>
      <div className="al-block">
        <p>Priority = (volume × minutes saved × loaded rate × P(success)) / (build cost + monthly run cost). Payback uses the dollar value of the time, volume × hours × rate × P(success), minus the p90 run cost.</p>
        <form className="al-form" action={scoreOpportunity}>
          <label>Process<input name="process" required placeholder="Invoice exception memos" /></label>
          <div className="al-grid-2">
            <label>Volume / month<input name="volume" type="number" min="0" defaultValue="2000" required /></label>
            <label>Minutes / task<input name="minutes" type="number" min="0" step="0.5" defaultValue="12" required /></label>
            <label>Loaded hourly rate<input name="rate" type="number" min="0" defaultValue="80" required /></label>
            <label>Error cost<input name="errorCost" type="number" min="0" defaultValue="25" /></label>
            <label>
              Category
              <select name="category" defaultValue="extraction">
                <option value="triage">Triage</option>
                <option value="extraction">Extraction</option>
                <option value="monitoring">Monitoring</option>
                <option value="rag">RAG Q&A</option>
                <option value="drafting">Drafting</option>
                <option value="support">Support agent</option>
                <option value="research">Deep research</option>
                <option value="coding">Coding (buy, don&apos;t build)</option>
              </select>
            </label>
            <label>
              Sensitivity
              <select name="sensitivity" defaultValue="internal">
                <option value="public">Public</option>
                <option value="internal">Internal</option>
                <option value="client_confidential">Client confidential</option>
                <option value="restricted">Restricted</option>
              </select>
            </label>
            <label>
              Frequency
              <select name="frequency" defaultValue="realtime">
                <option value="realtime">Realtime</option>
                <option value="nightly">Nightly</option>
                <option value="weekly">Weekly</option>
              </select>
            </label>
          </div>
          <button className="al-btn" type="submit">Score this agent</button>
        </form>
      </div>
      <div className="al-sec"><h2>Scored work</h2></div>
      <div className="al-feed">
        {plans.map((item) => (
          <article className="al-card" key={item.id}>
            <h3><a href={`/plans/${item.id}`}>{item.plan.title}</a></h3>
            <div className="al-stats" style={{ margin: "10px 0" }}>
              <div className="al-stat"><b>{item.plan.roi.weightedScore?.toFixed(0)}</b><span>Score / 100</span></div>
              <div className="al-stat"><b>{months(item.plan.roi.paybackMonths)}</b><span>Payback</span></div>
              <div className="al-stat"><b>{usd(item.plan.tokenPlan.monthlyP90)}</b><span>Token p90</span></div>
              <div className="al-stat"><b>{item.plan.roi.priorityIndex?.toFixed(0)}</b><span>Priority index</span></div>
            </div>
            {item.plan.roi.riskFlag ? <p className="al-error">Residual error cost is larger than the net labor benefit. Keep a person on the write.</p> : null}
          </article>
        ))}
      </div>
    </>
  );
}
