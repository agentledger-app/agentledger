import Link from "next/link";
import { Hero, SignalCard, Stats } from "@/components/cards";
import { PlanForm } from "@/components/plan-form";
import { ago, asOfEt, pct, usd } from "@/lib/format";
import { iconForFinding } from "@/components/thumbs";
import { bookmarks, homeStats } from "@/lib/store";

export default async function PlannerHome() {
  const data = await homeStats();
  const saved = await bookmarks();
  const plans = data.plans;
  return (
    <>
      <Hero
        kicker="Planner"
        first="Smarter agents"
        second="for a leaner token bill"
        sub={`${asOfEt()}. ${plans.length} saved plans. ${data.workflows} workflows in the ledger.`}
        series={data.series}
      />
      <Stats
        items={[
          { value: usd(data.spend), label: "Monthly spend" },
          { value: usd(data.savings), label: "Projected savings", tone: "good" },
          { value: String(data.workflows), label: "Active workflows" },
          { value: String(data.atRisk), label: "Budgets at risk", tone: data.atRisk ? "danger" : undefined },
        ]}
      />
      <div className="al-sec">
        <h2>Top savings opportunities</h2>
        <Link href="/linter">View all &gt;</Link>
      </div>
      <div className="al-feed">
        {data.findings.length === 0 ? <p className="al-note" style={{ padding: "0 20px" }}>No lint findings yet. Ingest a few calls first.</p> : null}
        {data.findings.map((finding) => (
          <SignalCard
            key={finding.id}
            href="/linter"
            title={finding.title}
            summary={`${finding.workflowName} · ${finding.step}. ${finding.fix}`}
            icon={iconForFinding(finding.kind)}
            severity={finding.severity}
            severityLabel={finding.severity[0].toUpperCase() + finding.severity.slice(1)}
            tags={[finding.workflowName, finding.kind.replaceAll("_", " ")]}
            when={usd(finding.savingsUsd)}
            share={`${finding.title} on ${finding.workflowName}/${finding.step}. Estimated savings ${usd(finding.savingsUsd)}. ${finding.fix}`}
            bookmarkRef={`finding:${finding.id}`}
            saved={saved.has(`finding:${finding.id}`)}
          />
        ))}
      </div>
      <div className="al-sec">
        <h2>Saved plans</h2>
        <Link href="/compare">Compare &gt;</Link>
      </div>
      <div className="al-feed">
        {plans.map((item) => {
          const savings = item.plan.tokenPlan.savingsPct;
          const severity = savings >= 0.6 ? "high" : savings >= 0.3 ? "medium" : "low";
          return (
            <SignalCard
              key={item.id}
              href={`/plans/${item.id}`}
              title={item.plan.title}
              summary={`${item.plan.summary} ${pct(savings)} under an all-mid baseline. p90 ${usd(item.plan.tokenPlan.perTaskP90)} per task.`}
              icon="plan"
              severity={severity}
              severityLabel={severity === "high" ? "High" : severity === "medium" ? "Medium" : "Low"}
              tags={[item.plan.platform.primary.split(" ")[0], item.plan.sensitivity.replaceAll("_", " ")]}
              when={ago(item.createdAt)}
              share={`${item.plan.title}: ${usd(item.plan.tokenPlan.monthlyP90)} / month at p90, ${pct(savings)} vs an unoptimized baseline.`}
              bookmarkRef={item.id}
              saved={saved.has(item.id)}
            />
          );
        })}
      </div>
      <div className="al-sec" id="compose">
        <h2>Plan an activity</h2>
      </div>
      <div className="al-block">
        <p className="al-kicker">New activity</p>
        <p style={{ marginTop: 0 }}>Describe the process in plain language. The app returns the workflow, what to build, the token plan, and the ROI.</p>
        <PlanForm />
      </div>
    </>
  );
}
