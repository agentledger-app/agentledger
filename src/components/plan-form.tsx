"use client";

import { useState } from "react";

export function PlanForm() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="al-form"
      onSubmit={async (event) => {
        event.preventDefault();
        setPending(true);
        setError(null);
        const response = await fetch("/api/plans", { method: "POST", body: new FormData(event.currentTarget) });
        const data = (await response.json()) as { id?: string; error?: string };
        if (!response.ok || !data.id) {
          setError(data.error || "Could not build the plan.");
          setPending(false);
          return;
        }
        window.location.href = `/plans/${data.id}`;
      }}
    >
      <label>
        Describe the activity
        <textarea name="description" required placeholder="When a supplier invoice arrives, extract the fields, match the PO, and post it after approval." />
      </label>
      <div className="al-grid-2">
        <label>
          Volume / month
          <input name="volume" type="number" min="0" defaultValue="1000" required />
        </label>
        <label>
          Frequency
          <select name="frequency" defaultValue="realtime">
            <option value="realtime">Realtime</option>
            <option value="hourly">Hourly</option>
            <option value="nightly">Nightly</option>
            <option value="weekly">Weekly</option>
            <option value="ad_hoc">Ad hoc</option>
          </select>
        </label>
        <label>
          Sensitivity
          <select name="sensitivity" defaultValue="internal">
            <option value="public">Public</option>
            <option value="internal">Internal</option>
            <option value="client_confidential">Client confidential</option>
            <option value="restricted">Restricted</option>
          </select>
        </label>
        <label>
          Budget USD / month
          <input name="budget" type="number" min="0" step="1" placeholder="Optional" />
        </label>
        <label>
          Media budget USD / month
          <input name="mediaBudget" type="number" min="0" step="1" placeholder="Optional: image, video, voice credits" />
        </label>
        <label>
          Minutes / task
          <input name="minutes" type="number" min="0" step="0.5" placeholder="Optional" />
        </label>
        <label>
          Loaded hourly rate
          <input name="rate" type="number" min="0" step="1" placeholder="Optional" />
        </label>
      </div>
      <label>
        Error cost if a wrong answer escapes
        <input name="errorCost" type="number" min="0" step="1" placeholder="Optional, dollars per miss" />
      </label>
      {error ? <p className="al-error">{error}</p> : null}
      <button className="al-btn" type="submit" disabled={pending}>{pending ? "Building the plan…" : "Build the plan"}</button>
      <p className="al-note">Without an API key, a heuristic splits the description into steps. Dollars, tiers, and the platform choice are always computed from the price table.</p>
    </form>
  );
}
