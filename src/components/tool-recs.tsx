import { saveCalibrationAction, savePlanUnitsAction, savePlanVideoAction, saveWeeklyLimitAction } from "@/app/actions";
import { pct, tokens, usd } from "@/lib/format";
import type { PlanAnalysis, StepAnalysis, ToolOption } from "@/lib/optimize";
import { BASIS_LABELS, CALIBRATION_INPUT_SCALE, CALIBRATION_METERS, EPISODE6_EXAMPLE, USAGE_PRESETS, USAGE_SOURCE, type MeterBasis, type UsageObservation } from "@/lib/usage";
import { techniqueSeconds, videoSeconds } from "@/lib/video";

/** A share of the weekly limit (0–1) as a percent, with two decimals under 10%. */
function pp(share: number) {
  const abs = Math.abs(share);
  return pct(share, abs > 0 && abs < 0.0001 ? 4 : abs < 0.001 ? 3 : abs < 0.1 ? 2 : 1);
}

function planDelta(saved: number) {
  if (Math.abs(saved) < 0.00005) return "no change in plan %";
  return saved > 0 ? `saves ${pp(saved)} of the weekly limit` : `uses ${pp(-saved)} more of the weekly limit`;
}

function BasisTag({ basis }: { basis: MeterBasis }) {
  const cls = basis === "calibrated" ? "al-tag al-verified" : basis === "free" ? "al-tag" : "al-tag medium";
  return <span className={cls} data-basis={basis}>{BASIS_LABELS[basis]}</span>;
}

function Badge({ verified }: { verified: boolean }) {
  return verified
    ? <span className="al-tag al-verified" title="Price or free licence read on the vendor's page">verified price</span>
    : <span className="al-tag medium" title="Planning estimate, not a published price">estimate</span>;
}

function Source({ option }: { option: ToolOption }) {
  const source = option.tool.source;
  if (!source) return <span className="al-note">No published source: estimate.</span>;
  return <a href={source.url} target="_blank" rel="noreferrer">{source.label}</a>;
}

function money(pair: { p50: number; p90: number }) {
  return `${usd(pair.p50)} / ${usd(pair.p90)}`;
}

function signed(value: number) {
  return value >= 0 ? `saves ${usd(value)}` : `costs ${usd(-value)} more`;
}

function RecCard({ step }: { step: StepAnalysis }) {
  const rec = step.recommended;
  const alternatives = step.options.filter((option) => option !== rec);
  return (
    <article className="al-card" data-testid="tool-rec">
      <div className="al-meta">
        <span className="al-tag">{step.typeLabel}</span>
        {step.workClass === "coding" || step.workClass === "monitoring" ? <span className="al-tag">counted as {step.workClass}</span> : null}
        {step.rounds.p50 > 1 ? <span className="al-tag">{step.rounds.p50}× rounds p50 · {step.rounds.p90}× p90</span> : null}
      </div>
      <h3 style={{ marginTop: 8 }}>{step.name}</h3>
      <p className="sum">
        <strong>Now:</strong> {step.model ?? "no model"} · {tokens(step.tokens.p50)} / {tokens(step.tokens.p90)} tokens
        {step.mediaUsd.p50 > 0 ? ` + ${usd(step.mediaUsd.p50)} / ${usd(step.mediaUsd.p90)} media credits` : ""} · <strong>{money(step.total)}</strong> per run (p50 / p90)
      </p>
      {rec ? (
        <div className="al-rec">
          <p><strong>Use instead:</strong> {rec.tool.name} <Badge verified={rec.tool.verified} /></p>
          <p className="al-note">{rec.tool.replaces}. {rec.tool.priceNote} Setup {rec.tool.setup} (~{rec.tool.setupHours} h).{rec.tool.tokenCut > 0 ? ` Cuts about ${pct(rec.tool.tokenCut)} of this step's tokens (estimate).` : ""} Source: <Source option={rec} /></p>
          <p>
            After: {tokens(rec.after.tokens.p50)} tokens · <strong>{money(rec.after.total)}</strong> per run.{" "}
            <span className={rec.savings.p50 >= 0 ? "al-good" : "al-error"}>p50 {signed(rec.savings.p50)}</span>,{" "}
            <span className={rec.savings.p90 >= 0 ? "al-good" : "al-error"}>p90 {signed(rec.savings.p90)}</span>.
          </p>
          <p data-testid="plan-share">
            Weekly limit per run: {pp(step.planShare.p50)} → <strong>{pp(rec.after.planShare.p50)}</strong> at p50 ({planDelta(rec.planSavings.p50)}), {pp(step.planShare.p90)} → {pp(rec.after.planShare.p90)} at p90.
            {rec.tool.videoSwap && step.video ? ` Generated video: ${Math.round(step.mediaUnits.p50)} s → ${Math.round(rec.after.planUnits.p50)} s per run.` : ""}
          </p>
          <p className="al-note">{rec.tool.note}</p>
        </div>
      ) : <p className="al-note">No swap beats the current setup for this step.</p>}
      {alternatives.length ? (
        <details>
          <summary>Alternatives ({alternatives.length})</summary>
          <ul>
            {alternatives.map((option) => (
              <li key={option.tool.id}>
                <strong>{option.tool.name}</strong> <Badge verified={option.tool.verified} /> {money(option.after.total)} per run, p50 {signed(option.savings.p50)}, p90 {signed(option.savings.p90)}; p50 {planDelta(option.planSavings.p50)}{option.tool.unit && (option.tool.planShare ?? "off") === "off" ? " (bills on that vendor's account, not your plan)" : option.tool.unit && option.tool.planShare === "scaled" ? " (plan % scaled by the API price ratio: estimate)" : ""}.{" "}
                {option.tool.priceNote} {!option.fits ? option.tool.fitNote : ""} {option.tool.note} <Source option={option} />
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}

export function ToolRecommendations({ analysis, planId, volume }: { analysis: PlanAnalysis; planId: string; volume: number }) {
  const { before, after, monthly, savings, weekly, media, driver } = analysis;
  const steps = analysis.steps.filter((step) => step.total.p90 > 0 || step.options.length);
  const recSteps = steps.filter((step) => step.options.length);
  const limit = weekly.limit;
  const unitLabel = limit.unit === "tokens" ? "tokens" : "API-equivalent $";
  return (
    <>
      <div className="al-sec" id="tools"><h2>5. Tool and platform recommendations</h2></div>
      <div className="al-block" data-testid="tool-recs-summary">
        <p>Per step, the cheapest way to get the work done, not only the cheapest model: deterministic scripts, local tools and dedicated media APIs in place of agent loops.</p>
        <div className="al-stats" style={{ margin: "8px 0" }}>
          <div className="al-stat"><b>{tokens(before.tokens.p50)} → {tokens(after.tokens.p50)}</b><span>Tokens / run p50</span></div>
          <div className="al-stat"><b>{tokens(before.tokens.p90)} → {tokens(after.tokens.p90)}</b><span>Tokens / run p90</span></div>
          <div className="al-stat"><b>{usd(before.total.p50)} → {usd(after.total.p50)}</b><span>Per run p50, tokens + media</span></div>
          <div className="al-stat"><b>{usd(monthly.before.total.p90)} → {usd(monthly.after.total.p90)}</b><span>Month p90 at {volume.toLocaleString("en-US")}</span></div>
        </div>
        <p>
          With every recommended swap: tokens fall {pct(savings.tokensPct.p50)} at p50 and {pct(savings.tokensPct.p90)} at p90; total cost falls {pct(savings.totalPct.p50)} at p50 and {pct(savings.totalPct.p90)} at p90 ({usd(savings.monthly.p90)} a month at p90).
          {analysis.loopShare > 0.3 ? ` Lip-sync and fix loops are ${pct(analysis.loopShare)} of this plan's p50 tokens today.` : ""}
        </p>
        <p className="al-note">Badges: <em>verified price</em> = read on the vendor&apos;s page on 2026-11-29; <em>estimate</em> = our planning number. Token cuts, setup hours and retake rates are estimates. Prices change: check the source before you switch.</p>
      </div>
      {recSteps.length ? (
        <div className="al-feed">{recSteps.map((step) => <RecCard key={step.id} step={step} />)}</div>
      ) : (
        <div className="al-block"><p className="al-note">This plan has no media, lip-sync, QC, render or fix-round steps, so the model choice above is already the main lever. Describe those steps in a new plan to get tool swaps.</p></div>
      )}

      <div className="al-sec" id="media"><h2>6. Media credits</h2></div>
      <div className="al-block" data-testid="media-meter">
        <p>Image, video and voice credits are a separate meter from tokens. Retakes multiply credits, so the forecast uses each step&apos;s rounds.</p>
        {analysis.hasMedia ? (
          <>
            <div className="al-scroll">
              <table className="al-table">
                <thead><tr><th>Step</th><th>Units / run</th><th>Unit price</th><th className="num">p50</th><th className="num">p90</th></tr></thead>
                <tbody>
                  {analysis.steps.filter((step) => step.media).map((step) => {
                    const price = media.book[step.media!.unit];
                    return (
                      <tr key={step.id}>
                        <td>{step.name}<div className="al-note">{step.typeLabel}</div></td>
                        <td>{step.media!.basis}<div className="al-note">× {round2(step.unitEstimate?.redo.p50 ?? step.rounds.p50)} / {round2(step.unitEstimate?.redo.p90 ?? step.rounds.p90)} with redos (p50 / p90)</div></td>
                        <td>{price.price > 0 ? `${usd(price.price)} per ${price.unitLabel}` : "No credits"}<div className="al-note">{price.provider}{price.source ? <> · <a href={price.source.url} target="_blank" rel="noreferrer">{price.source.label}</a></> : null} {price.price > 0 ? <Badge verified={price.verified} /> : null}</div></td>
                        <td className="num">{usd(step.mediaUsd.p50)}</td>
                        <td className="num">{usd(step.mediaUsd.p90)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="al-stats" style={{ margin: "8px 0" }}>
              <div className="al-stat"><b>{money(media.monthlyBefore)}</b><span>Media / month p50 / p90 now</span></div>
              <div className="al-stat"><b>{money(media.monthlyAfter)}</b><span>With swaps</span></div>
              <div className={`al-stat${media.overBefore ? " danger" : ""}`}><b>{media.budget != null ? usd(media.budget) : "Not set"}</b><span>Media budget / month</span></div>
              <div className="al-stat"><b>{money(monthly.before.tokenUsd)}</b><span>Tokens / month (separate)</span></div>
            </div>
            {media.overBefore ? <p className="al-error">Media credits at p90 ({usd(media.monthlyBefore.p90)}) are over the media budget{media.overAfter ? ", even with the swaps." : `. The recommended swaps bring p90 to ${usd(media.monthlyAfter.p90)}.`}</p> : null}
            {media.budget == null ? <p className="al-note">Set a media budget when you build a plan to get its own budget line and warning.</p> : null}
            <p className="al-note">Edit per-unit media prices on the <a href="/prices#media">Prices</a> page.</p>
            {analysis.steps.some((step) => step.unitEstimate && !step.video) ? <UnitsForm analysis={analysis} planId={planId} /> : null}
            {analysis.video ? <VideoModel analysis={analysis} planId={planId} /> : null}
          </>
        ) : <p className="al-note">No media steps in this plan.</p>}
      </div>

      <div className="al-sec" id="weekly"><h2>7. Plan weekly usage</h2></div>
      <div className="al-block" data-testid="weekly-usage">
        <p>How much of your subscription&apos;s weekly limit this workflow uses, counting tokens <em>and</em> media (images, video seconds, voice). {volume.toLocaleString("en-US")} runs a month is {weekly.before.runsPerWeek.toFixed(2)} a week.</p>
        <div className="al-stats" style={{ margin: "8px 0" }}>
          <div className="al-stat"><b>{pp(weekly.before.perRunP50)} → {pp(weekly.after.perRunP50)}</b><span>Per run p50, now → with swaps</span></div>
          <div className="al-stat"><b>{pp(weekly.before.perRunP90)} → {pp(weekly.after.perRunP90)}</b><span>Per run p90, now → with swaps</span></div>
          <div className={`al-stat${weekly.before.overP90 ? " danger" : ""}`}><b>{pp(weekly.before.pctP50)} / {pp(weekly.before.pctP90)}</b><span>Week p50 / p90 now</span></div>
          <div className={`al-stat${weekly.after.overP90 ? " danger" : ""}`}><b>{pp(weekly.after.pctP50)} / {pp(weekly.after.pctP90)}</b><span>Week p50 / p90 with swaps</span></div>
        </div>
        {weekly.before.driver ? (
          <p data-testid="weekly-driver"><strong>{weekly.before.driver === "media" ? "Media drives it" : "Tokens drive it"}:</strong> media is {pct(weekly.before.mediaShareP50)} and tokens {pct(weekly.before.tokensShareP50)} of this plan&apos;s p50 weekly use.</p>
        ) : null}
        <div className="al-scroll">
          <table className="al-table" data-testid="weekly-split">
            <thead><tr><th>Meter</th><th>Basis</th><th className="num">Per run p50 now</th><th className="num">p90 now</th><th className="num">p50 with swaps</th><th className="num">Units / run p50</th><th className="num">$ / run p50</th></tr></thead>
            <tbody>
              {weekly.before.split.map((row) => {
                const afterRow = weekly.after.split.find((item) => item.meter === row.meter);
                return (
                  <tr key={row.meter}>
                    <td>{row.label}</td>
                    <td><BasisTag basis={row.basis} /></td>
                    <td className="num">{pp(row.perRun.p50)}</td>
                    <td className="num">{pp(row.perRun.p90)}</td>
                    <td className="num">{pp(afterRow?.perRun.p50 ?? 0)}</td>
                    <td className="num">{unitText(row.meter, row.units.p50)}</td>
                    <td className="num">{usd(row.usd.p50)}</td>
                  </tr>
                );
              })}
              {weekly.after.split.filter((row) => !weekly.before.split.some((b) => b.meter === row.meter)).map((row) => (
                <tr key={`after-${row.meter}`}>
                  <td>{row.label}{row.source ? <div className="al-note">{row.source} (after swaps)</div> : null}</td>
                  <td><BasisTag basis={row.basis} /></td>
                  <td className="num">—</td>
                  <td className="num">—</td>
                  <td className="num">{pp(row.perRun.p50)}</td>
                  <td className="num">{unitText(row.meter, row.units.p50)}</td>
                  <td className="num">{usd(row.usd.p50)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {weekly.before.overP90 ? <p className="al-error">At p90 this workflow uses {pp(weekly.before.pctP90)} of your weekly limit, over 100%{weekly.after.overP90 ? ", even with the swaps." : `. With the swaps it drops to ${pp(weekly.after.pctP90)}.`}</p> : null}
        <p className="al-note">Every metered unit counts: tokens, images, video seconds, voice, lip sync, and paid tools or APIs a swap adds (billed in dollars; counted against your limit at their API-equivalent cost, an estimate).</p>
        <h3 style={{ marginTop: 12 }} id="calibrate">Calibrate from your usage</h3>
        {weekly.rates.calibrated ? (
          <ul data-testid="calibration-rates">
            {weekly.rates.observations.map((obs) => (
              <li key={obs.meter}>
                <span className="al-tag al-verified">calibrated from your usage</span> {obs.pct}% of the weekly limit for {unitText(obs.meter, obs.units)} = <strong>{rateText(obs)}</strong>.
              </li>
            ))}
            {weekly.rates.impliedLimitUsd ? <li className="al-note">Meters you did not calibrate are scaled from it: 100% of the weekly limit ≈ {usd(weekly.rates.impliedLimitUsd)} of API-list media spend (estimate).</li> : null}
          </ul>
        ) : (
          <p className="al-note" data-testid="calibration-none"><strong>Not calibrated: every meter uses the placeholder limit.</strong> Enter what a real run used to replace it.</p>
        )}
        <p className="al-note">Enter the % of your weekly limit a real run used for any unit type (fill only the rows you measured). Example, not applied: {EPISODE6_EXAMPLE.note}. Entering 7.3% for 175 s of video gives about 0.042% per video second. The script, voice, shot prompts and 19 stills took 1.2% on that run. Meters you leave blank are scaled from the ones you enter, or use the placeholder limit if you enter none.</p>
        <form className="al-form" action={saveCalibrationAction} data-testid="calibration-form">
          <input type="hidden" name="back" value={`/plans/${planId}`} />
          <div className="al-grid-2">
            {CALIBRATION_METERS.map((item) => {
              const obs = weekly.rates.observations.find((o) => o.meter === item.meter);
              return [
                <label key={`pct-${item.meter}`}>{item.label}: % of weekly limit<input name={`pct__${item.meter}`} type="number" min="0" max="100" step="any" placeholder={item.placeholderPct} defaultValue={obs ? obs.pct : undefined} /></label>,
                <label key={`units-${item.meter}`}>for this many {item.unitLabel}<input name={`units__${item.meter}`} type="number" min="0" step="any" placeholder={item.placeholderUnits} defaultValue={obs ? obs.units / CALIBRATION_INPUT_SCALE[item.meter] : undefined} /></label>,
              ];
            })}
          </div>
          <input type="hidden" name="note__video_second" value="720p" />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="al-btn ghost" type="submit">Save calibration</button>
            {weekly.rates.calibrated ? <button className="al-btn ghost" type="submit" name="clear" value="1">Clear calibration</button> : null}
          </div>
        </form>

        <h3 style={{ marginTop: 12 }}>Weekly limit placeholder</h3>
        <form className="al-form" action={saveWeeklyLimitAction}>
          <input type="hidden" name="back" value={`/plans/${planId}`} />
          <input type="hidden" name="previousPreset" value={limit.presetId} />
          <div className="al-grid-2">
            <label>
              Subscription
              <select name="preset" defaultValue={limit.presetId}>
                {USAGE_PRESETS.map((preset) => <option key={preset.id} value={preset.id}>{preset.label}</option>)}
              </select>
            </label>
            <label>
              Weekly limit ({unitLabel})
              <input name="amount" type="number" min="0" step="any" defaultValue={limit.amount} />
            </label>
          </div>
          <button className="al-btn ghost" type="submit">Save weekly limit</button>
        </form>
        <p className="al-note">
          {limit.confirmed ? "You entered this limit." : <strong>Unverified placeholder: edit it to match your usage page. </strong>}
          {" "}Vendors do not publish weekly caps in tokens or dollars. Presets assume Plus includes about its $8 price in API-equivalent usage and scale it by the 4× / 15× / 50× multiples on <a href={USAGE_SOURCE.url} target="_blank" rel="noreferrer">{USAGE_SOURCE.label}</a> (checked {USAGE_SOURCE.checked}). Uncalibrated, tokens and media are both compared with this dollar limit at API list prices{limit.unit === "tokens" ? "; with a token limit, media is not counted until you calibrate it" : ""}. Calibrated meters ignore it.
        </p>
      </div>

      <div className="al-sec" id="rework"><h2>8. Rework risk</h2></div>
      <div className="al-block" data-testid="rework-risk">
        {driver.before ? (
          <p><strong>p90 driver:</strong> {driver.before.name} ({driver.before.typeLabel}) is {pct(driver.beforeShare)} of the p90 run cost ({usd(driver.before.total.p90)} of {usd(before.total.p90)}).{driver.after && driver.after.id !== driver.before.id ? ` With the swaps, the driver becomes ${driver.after.name}.` : ""}</p>
        ) : null}
        <div className="al-scroll">
          <table className="al-table">
            <thead><tr><th>Step</th><th className="num">P(fix round)</th><th className="num">Extra tokens p50 / p90</th><th className="num">Extra $ p50 / p90</th></tr></thead>
            <tbody>
              {steps.filter((step) => step.rework.extraUsd.p90 > 0 || step.rework.pFix >= 0.15).map((step) => (
                <tr key={step.id}>
                  <td>{step.name}<div className="al-note">{step.typeLabel}{step.rework.pFixAfter != null ? ` · ${pct(step.rework.pFixAfter)} after the swap` : ""}</div></td>
                  <td className="num">{pct(step.rework.pFix)}</td>
                  <td className="num">{tokens(step.rework.extraTokens.p50)} / {tokens(step.rework.extraTokens.p90)}</td>
                  <td className="num">{money(step.rework.extraUsd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 style={{ marginTop: 12 }}>Get it right the first time</h3>
        <ul>
          {steps.filter((step) => step.rework.pFix >= 0.15).map((step) => (
            <li key={step.id}><strong>{step.typeLabel}:</strong> {step.rework.tips.join(" ")}</li>
          ))}
        </ul>
        <p className="al-note">Fix-round probabilities and rounds are planning estimates for typical generative media pipelines. Replace them with your ledger data once runs land.</p>
      </div>
    </>
  );
}

function unitText(meter: string, units: number) {
  if (meter === "tokens") return `${tokens(units)} tokens`;
  if (meter === "image") return `${Math.round(units * 10) / 10} images`;
  if (meter === "tts_1k_chars") return `${Math.round(units * 1000).toLocaleString("en-US")} chars`;
  if (meter === "api_usd") return usd(units);
  return `${Math.round(units)} s`;
}

function rateText(obs: UsageObservation) {
  const rate = obs.pct / 100 / obs.units;
  if (obs.meter === "tokens") return `${pct(rate * 1_000_000, 3)} per 1M tokens`;
  if (obs.meter === "image") return `${pct(rate, 3)} per image`;
  if (obs.meter === "tts_1k_chars") return `${pct(rate, 3)} per 1,000 characters`;
  if (obs.meter === "api_usd") return `${pct(rate, 3)} per $1 of API spend`;
  if (obs.meter === "lipsync_second") return `${pct(rate, 3)} per lip-synced second`;
  return `${pct(rate, 3)} per video second`;
}

const SOURCE_LABEL: Record<string, string> = { plan: "set on this plan", step: "from the step", description: "from the description", derived: "derived from the description", default: "default" };

function UnitsForm({ analysis, planId }: { analysis: PlanAnalysis; planId: string }) {
  const steps = analysis.steps.filter((step) => step.unitEstimate && step.media && !step.video);
  return (
    <div data-testid="units-form" id="units" style={{ marginTop: 12 }}>
      <h3>Units per run</h3>
      <p className="al-note">Read from the description (counts, lengths, durations, redo rates) where it says so; otherwise derived from the episode length or a labelled default. Edit any value; blank keeps the estimate.</p>
      <form className="al-form" action={savePlanUnitsAction}>
        <input type="hidden" name="planId" value={planId} />
        <div className="al-scroll">
          <table className="al-table">
            <thead><tr><th>Step</th><th>Estimate</th><th>Units / run</th><th>Redo %</th></tr></thead>
            <tbody>
              {steps.map((step) => {
                const est = step.unitEstimate!;
                const isTts = step.media!.unit === "tts_1k_chars";
                const scale = isTts ? 1000 : 1;
                return (
                  <tr key={step.id}>
                    <td>{step.name}<div className="al-note">{step.typeLabel}</div></td>
                    <td>{step.media!.basis}<div className="al-note">quantity {SOURCE_LABEL[est.quantitySource]}; redo {pct(est.redo.rate)} ({SOURCE_LABEL[est.redo.source]}), {pct(est.redo.p90 - 1)} on a bad run</div></td>
                    <td>
                      <input type="hidden" name="stepId" value={step.id} />
                      <input type="hidden" name={`scale__${step.id}`} value={scale} />
                      <input name={`qty__${step.id}`} type="number" min="0" step="any" aria-label={`${step.name} units per run ${isTts ? "(characters)" : step.media!.unit === "image" ? "(images)" : "(seconds)"}`} placeholder={String(Math.round(step.media!.perRun * scale * 10) / 10)} defaultValue={est.quantitySource === "plan" ? Math.round(step.media!.perRun * scale * 10) / 10 : undefined} />
                      <div className="al-note">{isTts ? "characters" : step.media!.unit === "image" ? "images" : "seconds"}</div>
                    </td>
                    <td><input name={`redo__${step.id}`} type="number" min="0" max="300" step="any" aria-label={`${step.name} redo rate`} placeholder={String(round1(est.redo.rate * 100))} defaultValue={est.redo.source === "plan" ? round1(est.redo.rate * 100) : undefined} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="al-btn ghost" type="submit">Save units</button>
          <button className="al-btn ghost" type="submit" name="reset" value="1">Use the estimates</button>
        </div>
      </form>
    </div>
  );
}

function VideoModel({ analysis, planId }: { analysis: PlanAnalysis; planId: string }) {
  const v = analysis.video!;
  const before = videoSeconds(v);
  const after = techniqueSeconds(v, "combo");
  const source = { plan: "set on this plan", step: "read from the video step", description: "read from the description", default: "default: put the length in the description or set it here" }[v.episodeSource];
  return (
    <div data-testid="video-model" id="video" style={{ marginTop: 12 }}>
      <h3>Video seconds</h3>
      <p>
        {Math.round(v.episodeSeconds)} s episode ({source}) × {pct(v.generatedShare)} generated × (1 + {pct(v.redoRate)} redos) = <strong>{Math.round(before.p50)} s</strong> per run at p50, {Math.round(before.p90)} s at p90 ({pct(v.redoRateP90)} redos on a bad run).
        {" "}With {pct(v.panShare)} of the runtime as pans and {pct(v.loopShare)} as reused idle loops ({v.characters} × {v.loopSeconds} s loops) and {pct(v.trimSaving)} trimmed: <strong>{Math.round(after.p50)} s</strong>.
      </p>
      <form className="al-form" action={savePlanVideoAction}>
        <input type="hidden" name="planId" value={planId} />
        <div className="al-grid-2">
          <label>Episode length (s)<input name="episodeSeconds" type="number" min="1" step="any" defaultValue={Math.round(v.episodeSeconds)} /></label>
          <label>Generated video share (%)<input name="generatedShare" type="number" min="0" max="100" step="any" defaultValue={round1(v.generatedShare * 100)} /></label>
          <label>Redo rate (%)<input name="redoRate" type="number" min="0" max="300" step="any" defaultValue={round1(v.redoRate * 100)} /></label>
          <label>Characters<input name="characters" type="number" min="1" step="1" defaultValue={v.characters} /></label>
          <label>Runtime as pans on stills (%)<input name="panShare" type="number" min="0" max="100" step="any" defaultValue={round1(v.panShare * 100)} /></label>
          <label>Runtime as reused idle loops (%)<input name="loopShare" type="number" min="0" max="100" step="any" defaultValue={round1(v.loopShare * 100)} /></label>
          <label>Idle loop length (s)<input name="loopSeconds" type="number" min="1" max="30" step="any" defaultValue={v.loopSeconds} /></label>
          <label>Trim saving (%)<input name="trimSaving" type="number" min="0" max="90" step="any" defaultValue={round1(v.trimSaving * 100)} /></label>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button className="al-btn ghost" type="submit">Save video inputs</button>
          <button className="al-btn ghost" type="submit" name="reset" value="1">Reset to defaults</button>
        </div>
      </form>
      <p className="al-note">Defaults (estimates): 100% generated, 10% redos (p90 assumes three times as many plus 20 points), 25% pans, 15% reused loops of 5 s per character, 10% trim saving.</p>
    </div>
  );
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function round2(value: number) {
  return Math.round(value * 100) / 100;
}
