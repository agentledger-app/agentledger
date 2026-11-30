import { usd } from "@/lib/format";
import { monthSpend, recentCalls, rollup } from "@/lib/store";

export const metadata = { title: "Cost ledger" };

export default function LedgerPage({ searchParams }: { searchParams: Promise<{ ingested?: string; dupes?: string; rejected?: string }> }) {
  return <LedgerBody searchParams={searchParams} />;
}

async function LedgerBody({ searchParams }: { searchParams: Promise<{ ingested?: string; dupes?: string; rejected?: string }> }) {
  const query = await searchParams;
  const spend = await monthSpend();
  const byWorkflow = await rollup("workflow");
  const byStep = await rollup("step");
  const byModel = await rollup("model");
  const calls = await recentCalls(25);
  return (
    <>
      <div className="al-sec"><h2>Unified cost ledger</h2></div>
      <div className="al-stats">
        <div className="al-stat"><b>{usd(spend)}</b><span>This month</span></div>
        <div className="al-stat"><b>{byModel.reduce((sum, row) => sum + row.calls, 0).toLocaleString("en-US")}</b><span>Calls ingested</span></div>
        <div className="al-stat"><b>{byWorkflow.length}</b><span>Workflows</span></div>
        <div className="al-stat"><b>{byModel[0]?.label.split(" ")[0] ?? "—"}</b><span>Top model</span></div>
      </div>
      {query.ingested ? (
        <p className="al-note" style={{ padding: "8px 20px" }}>
          Accepted {query.ingested}. Duplicates {query.dupes ?? 0}. Rejected {query.rejected ?? 0}.
        </p>
      ) : null}
      <div className="al-block">
        <h3>Send data in</h3>
        <p>Upload a file here, or POST JSON to <code>/api/ingest</code> with your ingest key from the <a href="/account">Account</a> page. Calls land in your ledger only. Records can be canonical, a LiteLLM spend log, or an OpenTelemetry span. Cost is computed from the price table.</p>
        <form className="al-form" action="/api/ingest" method="post" encType="multipart/form-data">
          <label>CSV or JSON file<input type="file" name="file" accept=".csv,.json,application/json,text/csv" required /></label>
          <button className="al-btn" type="submit">Upload</button>
        </form>
        <pre className="al-pre">{`curl -X POST https://agentledger-app.vercel.app/api/ingest \\
  -H 'Authorization: Bearer <your ingest key>' \\
  -H 'content-type: application/json' \\
  -d '{"workflow_id":"wf_policy_extract","task_id":"t-new","step":"extract","model":"claude-haiku-5.5","input_tokens":8000,"cached_tokens":6000,"output_tokens":400}'

# Media and paid tools: add media_unit (image, video_second, tts_1k_chars,
# lipsync_second or api_usd), media_units and, if you know it, media_cost_usd.
# Recorded media replaces the plan's estimate in the forecaster and budgets.
  -d '{"workflow_id":"wf_ep6","task_id":"ep6","step":"animate","model":"grok-imagine-video","media_unit":"video_second","media_units":175}'`}</pre>
      </div>
      <div className="al-split">
        <Table title="By workflow" rows={byWorkflow} />
        <Table title="By model" rows={byModel} />
      </div>
      <div className="al-block">
        <h3>By step</h3>
        <TableBody rows={byStep} />
      </div>
      <div className="al-block">
        <h3>Latest calls</h3>
        <div style={{ overflowX: "auto" }}>
          <table className="al-table">
            <thead>
              <tr>
                <th>When</th><th>Workflow</th><th>Step</th><th>Model</th>
                <th className="num">In</th><th className="num">Cached</th><th className="num">Out</th><th className="num">Cost</th>
              </tr>
            </thead>
            <tbody>
              {calls.map((call) => (
                <tr key={call.id}>
                  <td>{call.timestamp.slice(0, 16).replace("T", " ")}</td>
                  <td>{call.workflowName}</td>
                  <td>{call.step}</td>
                  <td>{call.model}</td>
                  <td className="num">{call.inputTokens.toLocaleString("en-US")}</td>
                  <td className="num">{call.cachedTokens.toLocaleString("en-US")}</td>
                  <td className="num">{call.outputTokens.toLocaleString("en-US")}</td>
                  <td className="num">{usd(call.cost)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

function Table({ title, rows }: { title: string; rows: { label: string; calls: number; cost: number }[] }) {
  return (
    <div className="al-block">
      <h3>{title}</h3>
      <TableBody rows={rows} />
    </div>
  );
}

function TableBody({ rows }: { rows: { label: string; calls: number; cost: number }[] }) {
  return (
    <table className="al-table">
      <thead><tr><th>Name</th><th className="num">Calls</th><th className="num">Cost</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.label}><td>{row.label}</td><td className="num">{row.calls.toLocaleString("en-US")}</td><td className="num">{usd(row.cost)}</td></tr>
        ))}
      </tbody>
    </table>
  );
}
