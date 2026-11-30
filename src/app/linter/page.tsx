import { PromptLinter } from "@/components/prompt-linter";
import { usd } from "@/lib/format";
import { findings } from "@/lib/store";

export const metadata = { title: "Context linter" };

export default async function LinterPage() {
  const rows = await findings();
  const total = rows.reduce((sum, row) => sum + row.savingsUsd, 0);
  return (
    <>
      <div className="al-sec"><h2>Cache and context linter</h2></div>
      <div className="al-stats">
        <div className="al-stat"><b>{rows.length}</b><span>Findings</span></div>
        <div className="al-stat"><b>{usd(total)}</b><span>Estimated savings</span></div>
        <div className="al-stat"><b>75%</b><span>Target hit rate</span></div>
        <div className="al-stat"><b>2k</b><span>Tool schema cap</span></div>
      </div>
      {rows.length === 0 ? <p className="al-note" style={{ padding: "0 20px" }}>No findings yet. Findings appear once calls land in the ledger.</p> : null}
      <p className="al-note" style={{ padding: "0 20px" }}>Savings on the same step are overlap-adjusted, so they never add up to more than that step costs.</p>
      <div className="al-feed">
        {rows.map((finding) => (
          <article className="al-card" key={finding.id}>
            <div className="al-meta">
              <span className={`al-tag ${finding.severity}`}>{finding.severity}</span>
              <span className="al-tag">{finding.workflowName}</span>
              <span className="al-tag">{finding.step}</span>
              <span className="al-when">{usd(finding.savingsUsd)}</span>
            </div>
            <h3 style={{ marginTop: 8 }}>{finding.title}</h3>
            <p className="sum">{finding.detail}</p>
            <p className="al-note"><strong>Fix. </strong>{finding.fix}</p>
          </article>
        ))}
      </div>
      <div className="al-block">
        <h3>Lint a prompt</h3>
        <PromptLinter />
      </div>
    </>
  );
}
