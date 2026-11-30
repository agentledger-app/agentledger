export function usd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 100) return sign + "$" + Math.round(abs).toLocaleString("en-US");
  if (abs >= 1) return sign + "$" + abs.toFixed(2);
  return sign + "$" + abs.toFixed(4);
}

export function pct(ratio: number, digits = 0): string {
  if (!Number.isFinite(ratio)) return "—";
  return (ratio * 100).toFixed(digits) + "%";
}

export function tokens(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return (value / 1_000_000).toFixed(2) + "M";
  if (abs >= 10_000) return Math.round(value / 1000) + "k";
  if (abs >= 1000) return (value / 1000).toFixed(1) + "k";
  return Math.round(value).toLocaleString("en-US");
}

export function num(value: number, digits = 0): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

export function months(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return "No payback";
  if (value < 0.1) return "< 0.1 mo";
  if (value > 120) return "> 10 yr";
  return value.toFixed(value >= 10 ? 0 : 1) + " mo";
}

export function slugify(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return slug || "activity";
}

export function parseNumber(value: FormDataEntryValue | null | undefined): number | null {
  if (value == null) return null;
  const text = String(value).trim();
  if (!text) return null;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return null;
  return parsed;
}

export function asOfEt(date = new Date()): string {
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
  return `As of ${formatted} ET`;
}

export function ago(iso: string, now = Date.now()): string {
  const delta = Math.max(0, now - new Date(iso).getTime());
  const minutes = Math.round(delta / 60000);
  if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 36) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

export function monthKey(date = new Date()): string {
  return date.toISOString().slice(0, 7);
}

export function monthWindow(date = new Date()): {
  key: string;
  start: string;
  end: string;
  dayOfMonth: number;
  daysInMonth: number;
} {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1));
  const end = new Date(Date.UTC(year, month + 1, 1));
  const daysInMonth = Math.round((end.getTime() - start.getTime()) / 86_400_000);
  return {
    key: monthKey(date),
    start: start.toISOString(),
    end: end.toISOString(),
    dayOfMonth: date.getUTCDate(),
    daysInMonth,
  };
}
