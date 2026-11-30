import { histogram } from "@/lib/forecast";
import { pct, usd } from "@/lib/format";
import { analyzePlan } from "@/lib/optimize";
import Link from "next/link";
import { getPlan, listPlans, mediaPrices, taskUsage, usageCalibration, weeklyLimit, workflows } from "@/lib/store";
import { fullForecast } from "@/lib/fullforecast";
import { planMeters } from "@/lib/planbudget";

export const metadata = { title: "Forecaster" };

export default async function ForecastPage({ searchParams }: { searchParams: Promise<{ workflow?: string; volume?: string; plan?: string }> }) {
  const query = await searchParams;
  const list = await workflows();
  const volume = Math.max(0, Number(query.volume || 10000) || 0);
  // A workflow that has no ledger data yet (for example a plan you just made) must not fall back to another workflow.
  if (query.workflow && !list.some((item) => item.id === query.workflow)) {
    const stored = query.plan ? await getPlan(query.plan) : null;
    const plan = stored?.plan.workflowId === query.workflow ? stored.plan : null;
    // Every metered unit: tokens plus media and paid tools, from the same analysis as the plan page.
    const analysis = plan ? analyzePlan(plan, { mediaBook: await mediaPrices(), weeklyLimit: await weeklyLimit(), calibration: await usageCalibration() }) : null;
    return (
      <>
        <div className="al-sec"><h2>Token forecaster</h2></div>
        <div className="al-block" data-testid="forecast-empty">
          <p className="al-kicker">{plan?.title ?? query.workflow}</p>
          <p><strong>No ledger data yet for this workflow.</strong> The forecaster projects from real task costs, and no calls with <code>workflow_id={query.workflow}</code> have been ingested.</p>
          {plan ? (
            <>
              <div className="al-stats" style={{ margin: "8px 0" }}>
                <div className="al-stat"><b>{usd(analysis!.before.total.p50)}</b><span>Plan p50 / task, tokens + media</span></div>
                <div className="al-stat"><b>{usd(analysis!.before.total.p90)}</b><span>Plan p90 / task, tokens + media</span></div>
                <div className="al-stat"><b>{usd(analysis!.before.total.p90 * volume)}</b><span>Month p90 at {volume.toLocaleString("en-US")}</span></div>
                <div className="al-stat"><b>{usd(analysis!.before.total.p90 * volume * plan.tokenPlan.retryBuffer)}</b><span>Budget p90 × {plan.tokenPlan.retryBuffer}</span></div>
                <div className="al-stat"><b>{pct(analysis!.weekly.before.perRunP50, 2)} / {pct(analysis!.weekly.before.perRunP90, 2)}</b><span>Weekly limit per task p50 / p90 ({analysis!.weekly.rates.calibrated ? "calibrated" : "placeholder"})</span></div>
              </div>
              <p className="al-note" data-testid="forecast-split">Per task p50: tokens {usd(analysis!.before.tokenUsd.p50)}, media and paid tools {usd(analysis!.before.mediaUsd.p50)}{analysis!.weekly.before.split.some((row) => row.meter !== "tokens" && row.usd.p50 > 0) ? ` (${analysis!.weekly.before.split.filter((row) => row.meter !== "tokens" && row.usd.p50 > 0).map((row) => `${row.label} ${usd(row.usd.p50)}`).join(", ")})` : ""}.</p>
              <p className="al-note">These are the planner&apos;s estimates, not ledger data. Send traces tagged with this workflow id (Account → ingest key) and the forecaster will switch to measured costs after the first tasks land.</p>
              <p><Link href={`/plans/${query.plan}`}>Back to the plan &gt;</Link></p>
            </>
          ) : <p className="al-note">Send traces tagged with this workflow id to forecast it.</p>}
        </div>
        {list.length ? (
          <div className="al-block">
            <p>Forecast a workflow that has ledger data:</p>
            <div className="al-row">{list.map((item) => <Link className="al-pill" key={item.id} href={`/forecast?workflow=${item.id}&volume=${volume}`}>{item.name}</Link>)}</div>
          </div>
        ) : null}
      </>
    );
  }
  const workflow = query.workflow ?? list[0]?.id;
  const usage = workflow ? await taskUsage(workflow) : { tasks: [], name: "No workflow" };
  const sample = { costs: usage.tasks.map((task) => task.tokenUsd + Object.values(task.media).reduce((sum, value) => sum + (value?.usd ?? 0), 0)), name: usage.name };
  // The plan for this workflow (the one linked, else the newest) supplies media and paid tools the ledger does not record.
  const explicit = query.plan ? await getPlan(query.plan) : null;
  const linked = explicit && explicit.plan.workflowId === workflow ? explicit : (await listPlans()).find((item) => item.plan.workflowId === workflow) ?? null;
  const [mediaBook, limit, calibration] = await Promise.all([mediaPrices(), weeklyLimit(), usageCalibration()]);
  const planAnalysis = linked ? analyzePlan(linked.plan, { mediaBook, weeklyLimit: limit, calibration }) : null;
  const full = fullForecast({ tasks: usage.tasks, planMeters: planAnalysis ? planMeters(planAnalysis) : null, volume, rates: planAnalysis?.weekly.rates ?? null, limit });
  const forecast = { ...full, ...{ p50: full.perTask.p50, p90: full.perTask.p90, monthlyP90: full.monthly.p90 }, mean: sample.costs.length ? sample.costs.reduce((a, b) => a + b, 0) / sample.costs.length : 0, min: sample.costs.length ? Math.min(...sample.costs) : 0, max: sample.costs.length ? Math.max(...sample.costs) : 0 };
  const bins = histogram(sample.costs, 8);
  const peak = Math.max(...bins.map((bin) => bin.count), 1);
  return (
    <>
      <div className="al-sec"><h2>Token forecaster</h2></div>
      <form className="al-block al-form" method="get">
        <div className="al-grid-2">
          <label>
            Workflow
            <select name="workflow" defaultValue={workflow}>
              {list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>
            Volume / month
            <input name="volume" type="number" min="0" defaultValue={volume} />
          </label>
        </div>
        <button className="al-btn" type="submit">Project</button>
      </form>
      <div className="al-stats">
        <div className="al-stat"><b>{usd(forecast.p50)}</b><span>p50 / task, all meters</span></div>
        <div className="al-stat"><b>{usd(forecast.p90)}</b><span>p90 / task, all meters</span></div>
        <div className="al-stat"><b>{usd(forecast.monthlyP90)}</b><span>Monthly burn p90</span></div>
        <div className="al-stat"><b>{usd(forecast.recommendedBudget)}</b><span>Budget p90 × 1.25</span></div>
      </div>
      <div className="al-block" data-testid="forecast-meters">
        <p>Every metered unit per task. Token costs (and any media the records carry) are measured from the ledger;{linked ? <> media and paid tools the records do not cover are <strong>estimated from plan</strong> <Link href={`/plans/${linked.id}`}>{linked.plan.title}</Link>.</> : " no plan is linked to this workflow, so only measured usage is counted."}</p>
        <div className="al-scroll">
          <table className="al-table">
            <thead><tr><th>Meter</th><th>Source</th><th className="num">p50 / task</th><th className="num">p90 / task</th></tr></thead>
            <tbody>
              {full.lines.map((line) => (
                <tr key={`${line.meter}-${line.origin}`}>
                  <td>{line.label}</td>
                  <td>{line.origin === "measured" ? <span className="al-tag al-verified">measured</span> : <span className="al-tag medium">estimated from plan</span>}</td>
                  <td className="num">{usd(line.usd.p50)}</td>
                  <td className="num">{usd(line.usd.p90)}</td>
                </tr>
              ))}
              <tr><td><strong>Total</strong></td><td className="al-note">measured task percentiles + plan estimate</td><td className="num"><strong>{usd(full.perTask.p50)}</strong></td><td className="num"><strong>{usd(full.perTask.p90)}</strong></td></tr>
            </tbody>
          </table>
        </div>
        {full.weekly ? (
          <div data-testid="forecast-weekly">
            <p><strong>Weekly limit:</strong> {pct(full.weekly.perTask.p50, 3)} / {pct(full.weekly.perTask.p90, 3)} per task (p50 / p90); {pct(full.weekly.week.p50, 2)} / {pct(full.weekly.week.p90, 2)} a week at {volume.toLocaleString("en-US")} a month.</p>
            <p className="al-note">{full.weekly.split.map((row) => `${row.label} ${pct(row.p50, 3)} (${row.origin}, ${row.basis === "calibrated" ? "calibrated" : row.basis === "scaled" ? "scaled from calibration" : row.basis})`).join("; ")}.</p>
          </div>
        ) : <p className="al-note">Calibrate on a plan page (section 7) to see this workflow&apos;s share of your weekly limit here.</p>}
      </div>
      <div className="al-block">
        <p className="al-kicker">{sample.name}</p>
        <p>
          {forecast.samples} task{forecast.samples === 1 ? "" : "s"} in the ledger.
          {forecast.enough ? " A 20–50 task sample is enough to start; this workflow has at least that." : " Fewer than 20 tasks. Treat the percentiles as a sketch until more traces land."}
          {" "}Mean {usd(forecast.mean)}. Range {usd(forecast.min)}–{usd(forecast.max)}.
        </p>
        <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 120 }}>
          {bins.map((bin) => (
            <div key={bin.from} style={{ flex: 1, display: "flex", flexDirection: "column", justifyContent: "flex-end", height: "100%" }}>
              <div style={{ height: `${(bin.count / peak) * 100}%`, background: "#1E5BD8", borderRadius: 6, minHeight: bin.count ? 4 : 0 }} />
            </div>
          ))}
        </div>
        <p className="al-note">Bars are the measured task-cost distribution. Monthly figures are percentile × the volume you entered, including any estimated-from-plan media. The recommended budget adds the 25% retry buffer from the report.</p>
      </div>
    </>
  );
}
