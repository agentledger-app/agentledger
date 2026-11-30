import { resetPrices, saveMediaPricesAction, savePrices } from "@/app/actions";
import { workedModel } from "@/lib/cost";
import { usd } from "@/lib/format";
import { mediaPrices, priceBook } from "@/lib/store";
import { DEFAULT_MEDIA_PRICES, MEDIA_PRICES_CHECKED } from "@/lib/media";
import { TOOL_CATALOG, TOOLS_CHECKED } from "@/lib/tools";

export const metadata = { title: "Price table" };

export default async function PricesPage({ searchParams }: { searchParams: Promise<{ saved?: string; reset?: string; media?: string }> }) {
  const query = await searchParams;
  const book = await priceBook();
  const worked = workedModel(book);
  const media = await mediaPrices();
  return (
    <>
      <div className="al-sec"><h2>Model price table</h2></div>
      <div className="al-block">
        <p className="al-kicker">Editable data · as of {book.asOf}</p>
        <p>Every cost in the app reads this table. Nothing in the math hardcodes a dollar rate. The seed was verified against provider pages on 28 Nov 2026. Saving updates the as-of date you type here.</p>
        {query.saved ? <p>Prices saved. Plans and the ledger recompute from this table.</p> : null}
        {query.reset ? <p>Restored the 28 Nov 2026 seed.</p> : null}
        {worked ? (
          <p>Worked model check at these prices, 10,000 tasks × 8 calls: all Sonnet {usd(worked.allSonnet)} → caching {usd(worked.withCaching)} → context engineering {usd(worked.withContext)} → routing {usd(worked.withRouting)}.</p>
        ) : <p>Add Haiku 5.5, Sonnet 5.5, and Opus 5.5 to rerun the worked-model check.</p>}
        <form action={savePrices} className="al-form">
          <div className="al-grid-2">
            <label>As-of date<input name="asOf" defaultValue={book.asOf} /></label>
            <label>Cache write multiplier<input name="cacheWrite" type="number" step="0.01" defaultValue={book.cacheWriteMultiplier} /></label>
            <label>Batch discount (fraction paid)<input name="batch" type="number" step="0.01" defaultValue={book.batchDiscount} /></label>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="al-table">
              <thead>
                <tr><th>Model</th><th>Tier</th><th className="num">Input $/MTok</th><th className="num">Output $/MTok</th><th className="num">Cache read ×</th><th>Notes</th></tr>
              </thead>
              <tbody>
                {book.models.map((model) => (
                  <tr key={model.id}>
                    <td>{model.label}<div className="al-note">{model.id}</div></td>
                    <td>{model.tier}</td>
                    <td className="num"><input name={`in__${model.id}`} type="number" step="0.01" defaultValue={model.inputPerMtok} style={{ width: 90 }} /></td>
                    <td className="num"><input name={`out__${model.id}`} type="number" step="0.01" defaultValue={model.outputPerMtok} style={{ width: 90 }} /></td>
                    <td className="num"><input name={`read__${model.id}`} type="number" step="0.01" defaultValue={model.cacheReadMultiplier} style={{ width: 80 }} /></td>
                    <td><input name={`notes__${model.id}`} defaultValue={model.notes} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="al-btn" type="submit">Save prices</button>
        </form>
        <form action={resetPrices}><button className="al-btn ghost" type="submit">Reset to 28 Nov 2026</button></form>
      </div>

      <div className="al-sec" id="media"><h2>Media credit prices</h2></div>
      <div className="al-block">
        <p>Image, video and voice credits are metered separately from tokens. These are the default prices for each step type before any tool swap. Defaults were read on the vendor pages on {MEDIA_PRICES_CHECKED}; an edited price is marked unverified.</p>
        {query.media ? <p>Media prices saved.</p> : null}
        <form action={saveMediaPricesAction} className="al-form">
          <div style={{ overflowX: "auto" }}>
            <table className="al-table">
              <thead><tr><th>Meter</th><th>Default provider</th><th className="num">$ per unit</th></tr></thead>
              <tbody>
                {Object.values(media).map((price) => (
                  <tr key={price.unit}>
                    <td>{price.label}<div className="al-note">per {price.unitLabel}</div></td>
                    <td>{price.provider}<div className="al-note">{DEFAULT_MEDIA_PRICES[price.unit].source ? <a href={DEFAULT_MEDIA_PRICES[price.unit].source!.url} target="_blank" rel="noreferrer">{DEFAULT_MEDIA_PRICES[price.unit].source!.label}</a> : "No credits by default"}{price.verified ? " · verified" : price.price > 0 ? " · edited, unverified" : ""}</div></td>
                    <td className="num"><input name={`media__${price.unit}`} type="number" step="0.001" min="0" defaultValue={price.price} style={{ width: 90 }} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="al-btn" type="submit">Save media prices</button>
        </form>
        <form action={saveMediaPricesAction}><input type="hidden" name="reset" value="1" /><button className="al-btn ghost" type="submit">Reset media prices</button></form>
      </div>

      <div className="al-sec" id="tools"><h2>Tool swap catalog</h2></div>
      <div className="al-block">
        <p>Non-LLM alternatives the planner can recommend per step. Prices marked verified were read on the source page on {TOOLS_CHECKED}; token cuts, setup hours and retake rates are estimates.</p>
        <div style={{ overflowX: "auto" }}>
          <table className="al-table">
            <thead><tr><th>Tool</th><th>Replaces</th><th>Price</th><th>Setup</th></tr></thead>
            <tbody>
              {TOOL_CATALOG.map((tool) => (
                <tr key={tool.id}>
                  <td>{tool.name}<div className="al-note">{tool.appliesTo.join(", ")} · {tool.kind.replace("_", " ")}</div></td>
                  <td>{tool.replaces}<div className="al-note">~{Math.round(tool.tokenCut * 100)}% of the step&apos;s tokens (estimate)</div></td>
                  <td>{tool.priceNote}<div className="al-note">{tool.verified ? "verified" : "estimate"}{tool.source ? <> · <a href={tool.source.url} target="_blank" rel="noreferrer">{tool.source.label}</a></> : null}</div></td>
                  <td>{tool.setup}<div className="al-note">~{tool.setupHours} h</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
