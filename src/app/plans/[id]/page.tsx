import Link from "next/link";
import { notFound } from "next/navigation";
import { adoptRoute, createBudgetForPlan } from "@/app/actions";
import { months, pct, usd } from "@/lib/format";
import { CachePlan } from "@/components/cache-plan";
import { ToolRecommendations } from "@/components/tool-recs";
import { analyzePlan } from "@/lib/optimize";
import { planEstimateFor } from "@/lib/planbudget";
import { getPlan, mediaPrices, usageCalibration, weeklyLimit } from "@/lib/store";

export default async function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const stored = await getPlan(id);
  if (!stored) notFound();
  const plan = stored.plan;
  const [mediaBook, limit, calibration] = await Promise.all([mediaPrices(), weeklyLimit(), usageCalibration()]);
  const analysis = analyzePlan(plan, { mediaBook, weeklyLimit: limit, calibration });
  const budget = planEstimateFor(id, plan, analysis);
  return (
    <>
      <CachePlan id={id} title={plan.title} summary={plan.summary} />
      <div className="al-sec">
        <h2>{plan.title}</h2>
        <Link href="/">All plans &gt;</Link>
      </div>
      <div className="al-block">
        <p className="al-kicker">{plan.source} · {plan.sensitivity.replaceAll("_", " ")} · {plan.frequency}</p>
        <p>{plan.summary}</p>
        <p className="al-note">{plan.sourceNote}</p>
      </div>
      <div className="al-stats">
        <div className="al-stat"><b>{usd(analysis.before.total.p50)}</b><span>p50 / task{analysis.hasMedia ? ", tokens + media" : ""}</span></div>
        <div className="al-stat"><b>{usd(analysis.before.total.p90)}</b><span>p90 / task{analysis.hasMedia ? ", tokens + media" : ""}</span></div>
        <div className="al-stat"><b>{usd(analysis.monthly.before.total.p90)}</b><span>Month at p90</span></div>
        <div className="al-stat"><b>{pct(analysis.weekly.before.perRunP50, 2)}</b><span>Weekly limit / task p50 ({analysis.weekly.rates.calibrated ? "calibrated" : "placeholder"})</span></div>
        <div className="al-stat"><b>{pct(plan.tokenPlan.savingsPct)}</b><span>Vs baseline</span></div>
      </div>

      <div className="al-sec"><h2>1. Workflow</h2></div>
      <div className="al-block">
        <p><strong>{plan.controlPlane}.</strong> {plan.controlPlaneDetail}</p>
        <div className="al-steps">
          {plan.steps.map((step, index) => (
            <div className="al-step" key={step.id}>
              <span className="al-tag">{index + 1} · {step.actor}</span>
              <b>{step.name}</b>
              <small>{step.runtime}{step.modelLabel ? ` · ${step.modelLabel}` : ""}</small>
            </div>
          ))}
        </div>
      </div>

      <div className="al-sec"><h2>2. What to build</h2></div>
      <div className="al-block">
        <p><strong>{plan.platform.primary}.</strong> {plan.platform.reason}</p>
        <p className="al-note">{plan.platform.tradeoff}</p>
      </div>
      <div className="al-feed">
        {plan.builds.map((item) => (
          <article className="al-card" key={item.name + item.where}>
            <div className="al-meta"><span className="al-tag">{item.count}</span><span className="al-tag">{item.where}</span></div>
            <h3 style={{ marginTop: 8 }}>{item.name}</h3>
            <p className="sum">{item.reason}</p>
            <p className="al-note">Trade-off: {item.tradeoff}</p>
            <p className="al-note">{item.steps.join(" · ")}</p>
          </article>
        ))}
      </div>

      <div className="al-sec"><h2>3. Token plan</h2></div>
      <div className="al-block">
        <p>{plan.tokenPlan.freeLane}</p>
        <p>{plan.tokenPlan.caching}</p>
        <p>{plan.tokenPlan.escalation}</p>
        {plan.tokenPlan.overBudget ? <p className="al-error">p90 monthly cost is over the budget you set ({usd(plan.budgetUsd ?? 0)}).</p> : null}
        <table className="al-table">
          <thead><tr><th>Step</th><th>Tier</th><th className="num">p50</th><th className="num">p90</th><th className="num">Baseline</th></tr></thead>
          <tbody>
            {plan.steps.filter((step) => step.baseline || step.p50).map((step) => (
              <tr key={step.id}>
                <td>{step.name}<div className="al-note">{step.lane}{step.roundsP50 && step.roundsP50 > 1 ? ` · ${step.roundsP50}× rounds p50, ${step.roundsP90}× p90` : ""}</div></td>
                <td>{step.tier}</td>
                <td className="num">{usd(step.p50)}</td>
                <td className="num">{usd(step.p90)}</td>
                <td className="num">{usd(step.baseline)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>Unoptimized month {usd(plan.tokenPlan.baselineMonthly)}. Optimized p50 {usd(plan.tokenPlan.monthlyP50)}. Recommended budget {usd(plan.tokenPlan.recommendedBudget)} (p90 × {plan.tokenPlan.retryBuffer}, plus ${plan.tokenPlan.opsMonthly} infra inside ROI).</p>
        <details>
          <summary>Assumptions</summary>
          <ul>{plan.assumptions.map((item) => <li key={item}>{item}</li>)}</ul>
        </details>
        {plan.steps.filter((step) => step.contextContract).slice(0, 1).map((step) => (
          <details key={step.id}>
            <summary>Context contract · {step.name}</summary>
            <pre className="al-pre">{step.contextContract}</pre>
          </details>
        ))}
      </div>

      <div className="al-sec"><h2>4. ROI</h2></div>
      <div className="al-block">
        {plan.roi.ready ? (
          <>
            <div className="al-stats" style={{ margin: "8px 0" }}>
              <div className="al-stat"><b>{plan.roi.weightedScore?.toFixed(0)}</b><span>Score / 100</span></div>
              <div className="al-stat"><b>{months(plan.roi.paybackMonths)}</b><span>Payback</span></div>
              <div className="al-stat"><b>{usd(plan.roi.monthlyLaborValue ?? 0)}</b><span>Labor value</span></div>
              <div className="al-stat"><b>{plan.roi.priorityIndex?.toFixed(0)}</b><span>Priority index</span></div>
            </div>
            <p>P(success) {(plan.roi.pSuccess ?? 0).toFixed(2)}. Build {plan.roi.buildDays} days, {usd(plan.roi.buildCost ?? 0)}. Run cost {usd(plan.roi.monthlyRunCost ?? 0)}. Residual error exposure {usd(plan.roi.residualErrorCost ?? 0)}.</p>
            {plan.roi.riskFlag ? <p className="al-error">Error cost dominates the labor benefit. Do not automate the write without review.</p> : null}
            <table className="al-table">
              <thead><tr><th>Factor</th><th>Weight</th><th className="num">Score</th></tr></thead>
              <tbody>
                {plan.roi.factors.map((factor) => (
                  <tr key={factor.name}><td>{factor.name}<div className="al-note">{factor.note}</div></td><td>{factor.weight}</td><td className="num">{Math.round(factor.score * 100)}</td></tr>
                ))}
              </tbody>
            </table>
          </>
        ) : <p>Add minutes per task and a loaded hourly rate to score payback. Token cost above does not need them.</p>}
        <table className="al-table">
          <thead><tr><th>Scenario</th><th className="num">Month p90</th><th className="num">Payback</th></tr></thead>
          <tbody>
            {plan.scenarios.map((scenario) => (
              <tr key={scenario.label}>
                <td>{scenario.label}<div className="al-note">{scenario.note}</div></td>
                <td className="num">{usd(scenario.monthlyP90)}</td>
                <td className="num">{months(scenario.paybackMonths)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <ToolRecommendations analysis={analysis} planId={id} volume={plan.volumePerMonth} />

      <div className="al-block">
        <div className="al-row">
          <a className="al-pill" href={`/api/plans/${id}/export?format=md`}>Markdown</a>
          <a className="al-pill" href={`/api/plans/${id}/export?format=pdf`}>PDF</a>
          <a className="al-pill" href={`/api/plans/${id}/export?format=yaml`}>Route YAML</a>
          <a className="al-pill" href={`/api/plans/${id}/export?format=litellm`}>LiteLLM config</a>
          <Link className="al-pill" href={`/forecast?workflow=${encodeURIComponent(plan.workflowId)}&volume=${plan.volumePerMonth}&plan=${id}`}>Open forecaster</Link>
        </div>
        <div className="al-row" style={{ marginTop: 10 }}>
          <a className="al-btn" href="#budget">Create budget for this workflow</a>
          <form action={adoptRoute}>
            <input type="hidden" name="planId" value={id} />
            <button className="al-btn ghost" type="submit">Export router config</button>
          </form>
        </div>
      </div>

      <div className="al-sec" id="budget"><h2>Budget for this workflow</h2></div>
      <div className="al-block" data-testid="plan-budget">
        <p>The full monthly figure at {plan.volumePerMonth.toLocaleString("en-US")} runs: tokens, media and paid tools.</p>
        <div className="al-scroll">
          <table className="al-table">
            <thead><tr><th>Meter</th><th className="num">Month p50</th><th className="num">Month p90</th></tr></thead>
            <tbody>
              {budget.split.map((row) => (
                <tr key={row.meter}><td>{row.label}{row.source ? <div className="al-note">{row.source}</div> : null}</td><td className="num">{usd(row.monthly.p50)}</td><td className="num">{usd(row.monthly.p90)}</td></tr>
              ))}
              <tr><td><strong>Total</strong></td><td className="num"><strong>{usd(budget.monthly.p50)}</strong></td><td className="num"><strong>{usd(budget.monthly.p90)}</strong></td></tr>
            </tbody>
          </table>
        </div>
        <p data-testid="plan-budget-recommended"><strong>Recommended budget: {usd(budget.recommended)}</strong> a month (p90 total × {budget.contingency} retry buffer).{plan.budgetUsd != null && Math.abs(plan.budgetUsd - budget.recommended) > 0.5 ? ` You typed ${usd(plan.budgetUsd)} when you built the plan; that is ${plan.budgetUsd < budget.recommended ? "below" : "above"} the recommendation.` : ""}</p>
        <form className="al-form" action={createBudgetForPlan}>
          <input type="hidden" name="planId" value={id} />
          <label>Budget amount (USD / month)<input name="amount" type="number" min="0" step="1" defaultValue={plan.budgetUsd ?? undefined} placeholder={String(budget.recommended)} /></label>
          <button className="al-btn" type="submit">Create budget for this workflow</button>
        </form>
        <p className="al-note">Leave the amount blank to use the recommendation. Media and paid-tool amounts are plan estimates until the ledger records them.</p>
      </div>
    </>
  );
}
