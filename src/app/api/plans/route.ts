import { createPlan } from "@/lib/store";
import type { Frequency, Sensitivity } from "@/lib/types";

import { currentUser } from "@/lib/auth";

export const runtime = "nodejs";

export async function POST(request: Request) {
  if (!(await currentUser())) return Response.json({ error: "Sign in required." }, { status: 401 });
  const form = await request.formData();
  const description = String(form.get("description") || "").trim();
  if (description.length < 8) {
    return Response.json({ error: "Describe the activity in a sentence or two." }, { status: 400 });
  }
  const volume = Number(form.get("volume") || 0);
  if (!Number.isFinite(volume) || volume < 0) {
    return Response.json({ error: "Volume must be a number." }, { status: 400 });
  }
  const budget = String(form.get("budget") || "").trim();
  const mediaBudget = String(form.get("mediaBudget") || "").trim();
  const minutes = String(form.get("minutes") || "").trim();
  const rate = String(form.get("rate") || "").trim();
  const errorCost = String(form.get("errorCost") || "").trim();
  try {
    const stored = await createPlan({
      description,
      volumePerMonth: volume,
      frequency: (String(form.get("frequency") || "realtime") as Frequency),
      sensitivity: (String(form.get("sensitivity") || "internal") as Sensitivity),
      budgetUsd: budget ? Number(budget) : null,
      mediaBudgetUsd: mediaBudget ? Number(mediaBudget) : null,
      minutesPerTask: minutes ? Number(minutes) : null,
      hourlyRate: rate ? Number(rate) : null,
      errorCost: errorCost ? Number(errorCost) : null,
    });
    return Response.json({ id: stored.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not build the plan.";
    return Response.json({ error: message }, { status: 500 });
  }
}
