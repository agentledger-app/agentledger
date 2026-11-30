import Link from "next/link";
import { BookmarkButton, ShareButton } from "./feed";
import { Thumb, type ThumbIcon } from "./thumbs";

export function Sparkline({ series }: { series: number[] }) {
  const values = series.length ? series : [0, 0];
  const max = Math.max(...values, 0.0001);
  const width = 132;
  const height = 44;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const d = values.map((value, index) => `${index === 0 ? "M" : "L"}${index * step},${height - 4 - (value / max) * (height - 8)}`).join(" ");
  return (
    <svg className="al-spark" viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path d={d} fill="none" stroke="#1E5BD8" strokeWidth="1.75" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Hero({ kicker, first, second, sub, series }: { kicker: string; first: string; second: string; sub: string; series?: number[] }) {
  return (
    <section className="al-hero">
      <div>
        <p className="al-kicker">{kicker}</p>
        <h1>
          {first}
          <br />
          <em>{second}</em>
        </h1>
        <p>{sub}</p>
      </div>
      {series ? <Sparkline series={series} /> : null}
    </section>
  );
}

export function Stats({ items }: { items: { value: string; label: string; tone?: "danger" | "good" }[] }) {
  return (
    <div className="al-stats" aria-label="Summary">
      {items.map((item) => (
        <div className={item.tone ? `al-stat ${item.tone}` : "al-stat"} key={item.label}>
          <b>{item.value}</b>
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

export function SignalCard({
  href,
  title,
  summary,
  icon,
  severity,
  severityLabel,
  tags,
  when,
  share,
  bookmarkRef,
  saved,
}: {
  href: string;
  title: string;
  summary: string;
  icon: ThumbIcon;
  severity: "high" | "medium" | "low";
  severityLabel: string;
  tags: string[];
  when: string;
  share: string;
  bookmarkRef?: string;
  saved?: boolean;
}) {
  return (
    <article className="al-card">
      <div className="al-card-top">
        <Thumb icon={icon} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="al-title-row">
            <h3><Link href={href}>{title}</Link></h3>
            {bookmarkRef ? <BookmarkButton refId={bookmarkRef} saved={Boolean(saved)} /> : null}
          </div>
          <p className="sum">{summary}</p>
          <div className="al-meta">
            <span className={`al-tag ${severity}`}>{severityLabel}</span>
            {tags.map((tag) => (
              <span className="al-tag" key={tag}>{tag}</span>
            ))}
            <span className="al-when">{when}</span>
          </div>
          <ShareButton text={share} />
        </div>
      </div>
    </article>
  );
}
