import { saveRouteAction } from "@/app/actions";
import { usd } from "@/lib/format";
import { routesToLiteLLM } from "@/lib/router";
import { listRoutes, priceBook, routePreview } from "@/lib/store";

export const metadata = { title: "Rules router" };

export default async function RouterPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string; exported?: string }> }) {
  const query = await searchParams;
  const routes = await listRoutes();
  const book = await priceBook();
  const blank = `route: new_route
constraints:
  sensitivity: internal
  max_cost_per_task_p90: 0.02
  latency_p95_ms: 8000
candidates:
  - { model: claude-haiku-5.5, lane: cheap }
  - { model: gpt-6-luna, lane: cheap, role: fallback }
  - { model: claude-sonnet-5.5, lane: mid, when: "validation_failed or difficulty>0.7" }
cache:
  provider_sticky: true
  prefix_ttl: 1h
predict:
  show_monthly_cost_at_volume: [5000, 20000, 100000]
assumptions:
  input_tokens: 6000
  prefix_tokens: 4000
  output_tokens: 500
  calls: 1
  cache_hit_rate: 0.85
  escalation_rate: 0.1
  escalation_rate_p90: 0.25
  batch: false
`;
  return (
    <>
      <div className="al-sec"><h2>Rules router</h2></div>
      {query.error ? <p className="al-error" style={{ padding: "0 20px" }}>{query.error}</p> : null}
      {query.saved ? <p className="al-note" style={{ padding: "0 20px" }}>Route saved.</p> : null}
      {query.exported ? <p className="al-note" style={{ padding: "0 20px" }}>{Number(query.exported) > 0 ? `Exported ${query.exported} route${query.exported === "1" ? "" : "s"} from the plan, one per model step.` : "That plan has no model steps to export."}</p> : null}
      {await Promise.all(routes.map(async (route) => {
        const preview = route.spec ? await routePreview(route.spec) : null;
        const litellm = route.spec ? routesToLiteLLM([route.spec], book) : "";
        return (
          <section className="al-block" key={route.id}>
            <p className="al-kicker">{route.name}</p>
            {route.error ? <p className="al-error">{route.error}</p> : null}
            {preview ? (
              <>
                <div className="al-stats" style={{ margin: "8px 0" }}>
                  <div className="al-stat"><b>{usd(preview.perTaskP50)}</b><span>p50 / task</span></div>
                  <div className="al-stat"><b>{usd(preview.perTaskP90)}</b><span>p90 / task</span></div>
                  <div className="al-stat"><b>{usd(preview.baselinePerTask)}</b><span>Baseline</span></div>
                  <div className="al-stat"><b>{preview.exceedsMax ? "Over" : "Within"}</b><span>p90 ceiling</span></div>
                </div>
                <table className="al-table">
                  <thead><tr><th>Volume</th><th className="num">Month p50</th><th className="num">Month p90</th></tr></thead>
                  <tbody>
                    {preview.volumes.map((row) => (
                      <tr key={row.volume}><td>{row.volume.toLocaleString("en-US")}</td><td className="num">{usd(row.p50)}</td><td className="num">{usd(row.p90)}</td></tr>
                    ))}
                  </tbody>
                </table>
                {preview.notes.map((note) => <p className="al-note" key={note}>{note}</p>)}
                <p><a href={`/api/routes/${route.id}/export`}>Download LiteLLM config</a></p>
                <details>
                  <summary>LiteLLM YAML</summary>
                  <pre className="al-pre">{litellm}</pre>
                </details>
              </>
            ) : null}
            <form className="al-form" action={saveRouteAction}>
              <input type="hidden" name="id" value={route.id} />
              <label>Authoring YAML<textarea name="yaml" defaultValue={route.yaml} rows={12} /></label>
              <button className="al-btn" type="submit">Save route</button>
            </form>
          </section>
        );
      }))}
      <section className="al-block">
        <h3>New route</h3>
        <form className="al-form" action={saveRouteAction}>
          <label>YAML<textarea name="yaml" defaultValue={blank} rows={14} /></label>
          <button className="al-btn" type="submit">Add route</button>
        </form>
      </section>
    </>
  );
}
