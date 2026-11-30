export default function Loading() {
  return (
    <div className="al-main" aria-busy="true" aria-label="Loading">
      <div style={{ padding: "24px 16px", display: "grid", gap: 12 }}>
        <div className="al-skel" style={{ width: 96 }} />
        <div className="al-skel" style={{ width: "60%", height: 28 }} />
        <div className="al-skel" style={{ width: "40%" }} />
        <div className="al-skel" style={{ height: 72 }} />
      </div>
    </div>
  );
}
