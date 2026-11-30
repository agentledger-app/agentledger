export type ThumbIcon = "cache" | "payload" | "schema" | "router" | "plan" | "model" | "output";

const common = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

export function iconForFinding(kind: string): ThumbIcon {
  if (kind === "prefix" || kind === "cache_hit") return "cache";
  if (kind === "raw_payload") return "payload";
  if (kind === "tool_schema") return "schema";
  if (kind === "output") return "output";
  return "plan";
}

export function Thumb({ icon }: { icon: ThumbIcon }) {
  return (
    <div className="al-thumb" aria-hidden="true">
      <ThumbSvg icon={icon} />
    </div>
  );
}

function ThumbSvg({ icon }: { icon: ThumbIcon }) {
  if (icon === "cache") {
    return (
      <svg {...common}>
        <ellipse cx="12" cy="6" rx="7" ry="3" />
        <path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6" />
        <path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" />
      </svg>
    );
  }
  if (icon === "payload") {
    return (
      <svg {...common}>
        <path d="M9 7 4 12l5 5" />
        <path d="m15 7 5 5-5 5" />
        <path d="m13 5-2 14" />
      </svg>
    );
  }
  if (icon === "schema") {
    return (
      <svg {...common}>
        <rect x="4" y="4" width="16" height="16" rx="2" />
        <path d="M4 9h16M4 14h16M9 9v11M15 9v11" />
      </svg>
    );
  }
  if (icon === "router") {
    return (
      <svg {...common}>
        <circle cx="6" cy="6" r="2" />
        <circle cx="6" cy="18" r="2" />
        <circle cx="18" cy="12" r="2" />
        <path d="M6 8v8M8 6h6a4 4 0 0 1 4 4" />
      </svg>
    );
  }
  if (icon === "model") {
    return (
      <svg {...common}>
        <rect x="6" y="6" width="12" height="12" rx="2" />
        <path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4" />
      </svg>
    );
  }
  if (icon === "output") {
    return (
      <svg {...common}>
        <path d="M6 4h9l3 3v13H6z" />
        <path d="M15 4v3h3M8 12h8M8 16h5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <rect x="5" y="3" width="14" height="18" rx="2" />
      <path d="M8 8h8M8 12h8M8 16h5" />
    </svg>
  );
}
