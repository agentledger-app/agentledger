import Link from "next/link";
import { Hero, SignalCard, Stats } from "@/components/cards";
import { asOfEt, pct, usd } from "@/lib/format";
import { homeStats, rollup } from "@/lib/store";

export const metadata = { title: "Dashboard" };

export default async function DashboardPage() {
  const data = await homeStats();
  const models = (await rollup("model")).slice(0, 4);
  const workflows = await rollup("workflow");
  const max = Math.max(...workflows.map((row) => row.cost), 0.0001);
  return (
    <>
      <Hero
        kicker="Dashboard"
        first="Where the money"
        second="actually goes"
        sub={`${asOfEt()}. Ingested spend this month, priced from the editable table.`}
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
      <div className="al-links">
        <Link href="/forecast">Forecaster</Link>
        <Link href="/linter">Context linter</Link>
        <Link href="/opportunities">Opportunity assessor</Link>
        <Link href="/prices">Price table</Link>
      </div>
      <div className="al-sec">
        <h2>Spend by workflow</h2>
        <Link href="/ledger">View all &gt;</Link>
      </div>
      <div className="al-feed">
        {workflows.map((row) => (
          <article className="al-card" key={row.key}>
            <h3 style={{ marginBottom: 8 }}>{row.label}</h3>
            <div className="al-bar"><span style={{ width: `${Math.max(4, (row.cost / max) * 100)}%` }} /></div>
            <div className="al-meta">
              <span className="al-tag">{usd(row.cost)}</span>
              <span className="al-tag">{row.calls.toLocaleString("en-US")} calls</span>
              <Link href={`/forecast?workflow=${row.key}`} className="al-when">Forecast &gt;</Link>
            </div>
          </article>
        ))}
      </div>
      <div className="al-sec">
        <h2>Spend by model</h2>
        <Link href="/ledger">Ledger &gt;</Link>
      </div>
      <div className="al-feed">
        {models.map((row) => {
          const share = data.spend > 0 ? row.cost / data.spend : 0;
          const severity = share > 0.45 ? "high" : share > 0.15 ? "medium" : "low";
          return (
            <SignalCard
              key={row.key}
              href="/prices"
              title={row.label}
              summary={`${row.calls.toLocaleString("en-US")} calls. ${pct(share)} of this month's ingested spend. Output tokens are priced from the table, not from a hardcoded rate.`}
              icon="model"
              severity={severity}
              severityLabel={severity === "high" ? "High" : severity === "medium" ? "Medium" : "Low"}
              tags={["Model", pct(share)]}
              when={usd(row.cost)}
              share={`${row.label} is ${usd(row.cost)} this month, ${pct(share)} of spend.`}
            />
          );
        })}
      </div>
    </>
  );
}
