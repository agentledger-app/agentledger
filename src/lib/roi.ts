export type OpportunityAssessment = {
  priorityIndex: number;
  weightedScore: number;
  factors: { name: string; weight: string; score: number; note: string }[];
  monthlyLaborValue: number;
  residualErrorCost: number;
  netMonthlyBenefit: number;
  paybackMonths: number | null;
  annualRoi: number | null;
  pSuccess: number;
  riskFlag: boolean;
};

export type OpportunityInput = {
  volume: number;
  minutesPerTask: number;
  hourlyRate: number;
  errorCost: number;
  pSuccess: number;
  buildCost: number;
  monthlyRunCost: number;
  frequency: number;
  verifiability: number;
  valuePerRun: number;
  errorTolerance: number;
  dataReadiness: number;
  tokenIntensityInverse: number;
};

const WEIGHTS: { key: keyof OpportunityInput; name: string; weight: number; label: string }[] = [
  { key: "frequency", name: "Frequency", weight: 0.25, label: "25%" },
  { key: "verifiability", name: "Verifiability", weight: 0.2, label: "20%" },
  { key: "valuePerRun", name: "Value per run", weight: 0.2, label: "20%" },
  { key: "errorTolerance", name: "Error tolerance", weight: 0.15, label: "15%" },
  { key: "dataReadiness", name: "Data readiness", weight: 0.1, label: "10%" },
  { key: "tokenIntensityInverse", name: "Token intensity (inverse)", weight: 0.1, label: "10%" },
];

/** Section 2 priority index. Minutes are not converted to hours; the ratio is the published formula. */
export function priorityIndex(input: Pick<OpportunityInput, "volume" | "minutesPerTask" | "hourlyRate" | "pSuccess" | "buildCost" | "monthlyRunCost">): number {
  const denominator = input.buildCost + input.monthlyRunCost;
  if (denominator <= 0) return 0;
  return (input.volume * input.minutesPerTask * input.hourlyRate * input.pSuccess) / denominator;
}

export function monthlyLaborValue(volume: number, minutesPerTask: number, hourlyRate: number, pSuccess: number): number {
  return Math.max(0, volume) * (Math.max(0, minutesPerTask) / 60) * Math.max(0, hourlyRate) * clamp01(pSuccess);
}

export function frequencyScore(volume: number): number {
  if (volume >= 300) return 1;
  if (volume >= 100) return 0.75;
  if (volume >= 40) return 0.45;
  if (volume >= 8) return 0.25;
  return 0.1;
}

export function valueScore(minutes: number): number {
  if (minutes >= 30) return 1;
  if (minutes >= 10) return 0.85;
  if (minutes >= 5) return 0.55;
  if (minutes >= 1) return 0.3;
  return 0.1;
}

export function tokenIntensityScore(inputTokensPerTask: number): number {
  if (inputTokensPerTask <= 0) return 1;
  if (inputTokensPerTask < 8_000) return 1;
  if (inputTokensPerTask < 30_000) return 0.7;
  if (inputTokensPerTask < 100_000) return 0.4;
  return 0.15;
}

export function errorToleranceScore(errorCost: number, minutes: number, hourlyRate: number): number {
  if (errorCost <= 0) return 0.85;
  const labor = (Math.max(minutes, 0) / 60) * Math.max(hourlyRate, 0);
  if (labor <= 0) return 0.4;
  const ratio = errorCost / labor;
  if (ratio < 0.25) return 0.9;
  if (ratio < 1) return 0.65;
  if (ratio < 5) return 0.4;
  return 0.2;
}

export function assessOpportunity(input: OpportunityInput): OpportunityAssessment {
  const pSuccess = clamp01(input.pSuccess);
  const labor = monthlyLaborValue(input.volume, input.minutesPerTask, input.hourlyRate, pSuccess);
  const residualErrorCost = Math.max(0, input.volume) * (1 - pSuccess) * Math.max(0, input.errorCost);
  const net = labor - Math.max(0, input.monthlyRunCost);
  const paybackMonths = net > 0 ? Math.max(0, input.buildCost) / net : null;
  const annualRoi = input.buildCost > 0 && paybackMonths != null ? (net * 12 - input.buildCost) / input.buildCost : null;
  const factors = WEIGHTS.map((factor) => ({
    name: factor.name,
    weight: factor.label,
    score: clamp01(Number(input[factor.key]) || 0),
    note: "",
  }));
  const weightedScore = factors.reduce((sum, factor, index) => sum + factor.score * WEIGHTS[index].weight, 0) * 100;
  return {
    priorityIndex: priorityIndex(input),
    weightedScore,
    factors,
    monthlyLaborValue: labor,
    residualErrorCost,
    netMonthlyBenefit: net,
    paybackMonths,
    annualRoi,
    pSuccess,
    riskFlag: residualErrorCost > Math.max(net, 0),
  };
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
