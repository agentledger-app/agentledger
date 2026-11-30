import Link from "next/link";
import { months, pct, usd } from "@/lib/format";
import { listPlans } from "@/lib/store";

export const metadata = { title: "Compare plans" };

export default async function ComparePage() {
  const plans = await listPlans();
  return (
    <>
      <div className="al-sec"><h2>Compare plans</h2><Link href="/">Back &gt;</Link></div>
      <div className="al-block" style={{ overflowX: "auto" }}>
        <table className="al-table">
          <thead>
            <tr>
              <th>Plan</th><th className="num">Volume</th><th className="num">p90 / task</th><th className="num">Month p90</th>
              <th className="num">Savings</th><th className="num">Payback</th><th>Platform</th>
            </tr>
          </thead>
          <tbody>
            {plans.map((item) => (
              <tr key={item.id}>
                <td><Link href={`/plans/${item.id}`}>{item.plan.title}</Link></td>
                <td className="num">{item.plan.volumePerMonth.toLocaleString("en-US")}</td>
                <td className="num">{usd(item.plan.tokenPlan.perTaskP90)}</td>
                <td className="num">{usd(item.plan.tokenPlan.monthlyP90)}</td>
                <td className="num">{pct(item.plan.tokenPlan.savingsPct)}</td>
                <td className="num">{months(item.plan.roi.paybackMonths)}</td>
                <td>{item.plan.platform.primary}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
