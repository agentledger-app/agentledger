"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { buildPlan } from "@/lib/planner";
import { analyzePlan } from "@/lib/optimize";
import { planEstimateFor } from "@/lib/planbudget";
import {
  adoptPlanRoute,
  getPlan,
  mediaPrices,
  usageCalibration,
  weeklyLimit,
  budgetFromPlan,
  createPlanDirect,
  priceBook,
  resetPriceBook,
  saveBudget,
  savePriceBook,
  saveMediaPrices,
  saveRoute,
  saveWeeklyLimit,
  saveUsageCalibration,
  savePlanVideo,
  savePlanUnits,
  sendTestAlert,
  toggleBookmark as toggle,
} from "@/lib/store";
import type { Category, Frequency, Sensitivity } from "@/lib/types";
import { CALIBRATION_INPUT_SCALE, CALIBRATION_METERS, USAGE_PRESETS, cleanObservation, type UsageObservation } from "@/lib/usage";
import type { UnitOverride, VideoSettings } from "@/lib/types";
import { DEFAULT_MEDIA_PRICES } from "@/lib/media";
import type { MediaUnit } from "@/lib/steptypes";

function num(value: FormDataEntryValue | null): number {
  const parsed = Number(value ?? "");
  return Number.isFinite(parsed) ? parsed : 0;
}

export async function toggleBookmark(formData: FormData) {
  const ref = String(formData.get("ref") || "");
  if (ref) await toggle(ref);
  revalidatePath("/");
}

export async function savePrices(formData: FormData) {
  const current = await priceBook();
  const models = current.models.map((model) => ({
    ...model,
    inputPerMtok: num(formData.get(`in__${model.id}`)),
    outputPerMtok: num(formData.get(`out__${model.id}`)),
    cacheReadMultiplier: num(formData.get(`read__${model.id}`)),
    notes: String(formData.get(`notes__${model.id}`) ?? model.notes),
  }));
  await savePriceBook({
    asOf: String(formData.get("asOf") || current.asOf),
    cacheWriteMultiplier: num(formData.get("cacheWrite")) || current.cacheWriteMultiplier,
    batchDiscount: num(formData.get("batch")) || current.batchDiscount,
    models,
  });
  revalidatePath("/");
  redirect("/prices?saved=1");
}

export async function resetPrices() {
  await resetPriceBook();
  revalidatePath("/");
  redirect("/prices?reset=1");
}

export async function saveBudgetAction(formData: FormData) {
  await saveBudget({
    id: String(formData.get("id") || "") || undefined,
    name: String(formData.get("name") || "Budget"),
    scope: String(formData.get("scope") || "workflow") === "team" ? "team" : "workflow",
    scopeId: String(formData.get("scopeId") || ""),
    amount: num(formData.get("amount")),
    webhookUrl: String(formData.get("webhook") || ""),
    email: String(formData.get("email") || ""),
    degrade: {
      enabled: formData.get("enabled") === "on",
      at50: String(formData.get("at50") || "lower_reasoning"),
      at80: String(formData.get("at80") || "lower_tier"),
      at100: String(formData.get("at100") || "batch"),
    },
  });
  revalidatePath("/budgets");
  redirect("/budgets");
}

export async function testAlertAction(formData: FormData) {
  await sendTestAlert(String(formData.get("id") || ""));
  revalidatePath("/budgets");
}

export async function createBudgetForPlan(formData: FormData) {
  const id = String(formData.get("planId") || "");
  const stored = await getPlan(id);
  if (!stored) redirect("/budgets");
  // Recompute the full monthly figure server-side; only the typed amount comes from the form.
  const [mediaBook, limit, calibration] = await Promise.all([mediaPrices(), weeklyLimit(), usageCalibration()]);
  const estimate = planEstimateFor(id, stored.plan, analyzePlan(stored.plan, { mediaBook, weeklyLimit: limit, calibration }));
  const typedRaw = String(formData.get("amount") ?? "").trim();
  const typed = typedRaw === "" ? null : num(typedRaw);
  await budgetFromPlan(id, estimate, typed);
  revalidatePath("/budgets");
  redirect("/budgets");
}

export async function saveRouteAction(formData: FormData) {
  const id = String(formData.get("id") || `route_${crypto.randomUUID().slice(0, 8)}`);
  try {
    await saveRoute(id, String(formData.get("yaml") || ""));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid YAML";
    redirect(`/router?error=${encodeURIComponent(message)}`);
  }
  revalidatePath("/router");
  redirect("/router?saved=1");
}

export async function adoptRoute(formData: FormData) {
  const count = await adoptPlanRoute(String(formData.get("planId") || ""));
  revalidatePath("/router");
  redirect(`/router?exported=${count}`);
}

export async function scoreOpportunity(formData: FormData) {
  const category = String(formData.get("category") || "extraction") as Category;
  const name = String(formData.get("process") || "Candidate agent");
  const volume = num(formData.get("volume"));
  const minutes = num(formData.get("minutes"));
  const rate = num(formData.get("rate"));
  const errorCost = num(formData.get("errorCost"));
  const sensitivity = String(formData.get("sensitivity") || "internal") as Sensitivity;
  const book = await priceBook();
  const plan = buildPlan(
    {
      title: name,
      summary: `Opportunity assessment for ${name}.`,
      steps: [
        { id: "t", name: "Work arrives", kind: "trigger", category: "integration", description: name, writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 1 },
        { id: "a", name: name, kind: "agent", category, description: name, writesSideEffect: false, needsDurableState: category === "research", unknownPath: category === "support" || category === "research", loopIterations: category === "research" ? 12 : category === "support" ? 4 : 1, toolCount: category === "support" ? 4 : 1, saasHops: 0 },
        { id: "v", name: "Check the output", kind: "code", category: "integration", description: "Schema or rule check.", writesSideEffect: false, needsDurableState: false, unknownPath: false, loopIterations: 1, toolCount: 0, saasHops: 0 },
      ],
    },
    {
      description: `${name}. Volume ${volume} per month.`,
      volumePerMonth: volume,
      frequency: (String(formData.get("frequency") || "realtime") as Frequency),
      sensitivity,
      budgetUsd: null,
      minutesPerTask: minutes,
      hourlyRate: rate,
      errorCost,
    },
    book,
    { source: "heuristic", sourceNote: "Scored by the opportunity assessor from the section 2 formula. Token cost uses the same planner as a new activity." },
  );
  const id = await createPlanDirect(plan);
  redirect(`/plans/${id}`);
}

export async function saveWeeklyLimitAction(formData: FormData) {
  const presetId = String(formData.get("preset") || "super");
  const preset = USAGE_PRESETS.find((item) => item.id === presetId) ?? USAGE_PRESETS[0];
  const typed = num(formData.get("amount"));
  const changedPreset = String(formData.get("previousPreset") || "") !== preset.id;
  // Picking a different preset loads its placeholder; otherwise keep the number the user typed.
  const amount = changedPreset || typed <= 0 ? preset.amount : typed;
  await saveWeeklyLimit({ presetId: preset.id, label: preset.label, unit: preset.unit, amount, confirmed: !changedPreset && typed > 0 });
  const back = String(formData.get("back") || "/");
  revalidatePath(back);
  redirect(back.startsWith("/") ? `${back}#weekly` : "/");
}

export async function saveMediaPricesAction(formData: FormData) {
  if (formData.get("reset")) {
    await saveMediaPrices(null);
  } else {
    const overrides: Partial<Record<MediaUnit, number>> = {};
    for (const unit of Object.keys(DEFAULT_MEDIA_PRICES) as MediaUnit[]) {
      const raw = formData.get(`media__${unit}`);
      if (raw != null && String(raw).trim() !== "") overrides[unit] = num(raw);
    }
    await saveMediaPrices(overrides);
  }
  revalidatePath("/");
  redirect("/prices?media=1#media");
}

function backTo(formData: FormData, hash: string) {
  const back = String(formData.get("back") || "/");
  const safe = back.startsWith("/") && !back.startsWith("//") ? back : "/";
  revalidatePath(safe);
  redirect(`${safe}${hash}`);
}

/** Saves measured usage (for example 7.3% of the weekly limit for 175 s of 720p video). Empty rows are skipped. */
export async function saveCalibrationAction(formData: FormData) {
  if (formData.get("clear")) {
    await saveUsageCalibration({ observations: [], savedAt: new Date().toISOString() });
  } else {
    const observations: UsageObservation[] = [];
    for (const { meter } of CALIBRATION_METERS) {
      const units = num(formData.get(`units__${meter}`)) * CALIBRATION_INPUT_SCALE[meter];
      const obs = cleanObservation(meter, formData.get(`pct__${meter}`), units, String(formData.get(`note__${meter}`) || "") || undefined);
      if (obs) observations.push(obs);
    }
    await saveUsageCalibration({ observations, savedAt: new Date().toISOString() });
  }
  backTo(formData, "#weekly");
}

function optionalNumber(formData: FormData, key: string, divide = 1): number | undefined {
  const raw = String(formData.get(key) ?? "").trim();
  if (raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n / divide : undefined;
}

/** Saves the plan's video-seconds inputs. Percent fields are entered as 0–100. */
export async function savePlanVideoAction(formData: FormData) {
  const planId = String(formData.get("planId") || "");
  if (!/^plan_[A-Za-z0-9_-]+$/.test(planId)) redirect("/");
  const video: VideoSettings = formData.get("reset")
    ? {}
    : {
        episodeSeconds: optionalNumber(formData, "episodeSeconds") ?? null,
        generatedShare: optionalNumber(formData, "generatedShare", 100),
        redoRate: optionalNumber(formData, "redoRate", 100),
        panShare: optionalNumber(formData, "panShare", 100),
        loopShare: optionalNumber(formData, "loopShare", 100),
        characters: optionalNumber(formData, "characters"),
        loopSeconds: optionalNumber(formData, "loopSeconds"),
        trimSaving: optionalNumber(formData, "trimSaving", 100),
      };
  await savePlanVideo(planId, video);
  revalidatePath(`/plans/${planId}`);
  redirect(`/plans/${planId}#video`);
}

/** Saves per-step unit quantities and redo rates (redo entered as 0–100%). Blank fields fall back to the estimate. */
export async function savePlanUnitsAction(formData: FormData) {
  const planId = String(formData.get("planId") || "");
  if (!/^plan_[A-Za-z0-9_-]+$/.test(planId)) redirect("/");
  const units: Record<string, UnitOverride> = {};
  if (!formData.get("reset")) {
    for (const stepId of formData.getAll("stepId").map(String).filter((id) => /^[A-Za-z0-9_.-]{1,80}$/.test(id))) {
      const scale = Number(formData.get(`scale__${stepId}`) || 1) || 1;
      const quantity = optionalNumber(formData, `qty__${stepId}`);
      const redoRate = optionalNumber(formData, `redo__${stepId}`, 100);
      if (quantity != null || redoRate != null) units[stepId] = { quantity: quantity != null ? quantity / scale : null, redoRate: redoRate ?? null };
    }
  }
  await savePlanUnits(planId, units);
  revalidatePath(`/plans/${planId}`);
  redirect(`/plans/${planId}#units`);
}
