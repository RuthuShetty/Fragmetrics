import type { ChartWindowMode } from "../theme/echartsTheme";

const WINDOW_OPTIONS: Array<{ id: ChartWindowMode; label: string }> = [
  { id: "10", label: "Last 10" },
  { id: "20", label: "Last 20" },
  { id: "50", label: "Last 50" },
  { id: "100", label: "Last 100" },
  { id: "all", label: "All Matches" },
  { id: "custom", label: "Custom Date Range" },
];

export function ChartWindowBar({
  windowMode,
  onChangeMode,
  customStart,
  customEnd,
  onChangeStart,
  onChangeEnd,
  totalMatches,
  shownMatches,
  hasDates,
}: {
  windowMode: ChartWindowMode;
  onChangeMode: (m: ChartWindowMode) => void;
  customStart: string;
  customEnd: string;
  onChangeStart: (v: string) => void;
  onChangeEnd: (v: string) => void;
  totalMatches: number;
  shownMatches: number;
  hasDates: boolean;
}) {
  return (
    <div
      className="fm-panel"
      style={{
        padding: "10px 14px",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: "10px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <span className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
          TREND WINDOW ({shownMatches}/{totalMatches} MATCHES):
        </span>
        {WINDOW_OPTIONS.filter((o) => o.id !== "custom" || hasDates).map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`fm-btn ${windowMode === opt.id ? "is-selected" : ""}`}
            style={{ padding: "4px 10px", fontSize: "11px" }}
            onClick={() => onChangeMode(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      {windowMode === "custom" && hasDates && (
        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          <label className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
            FROM{" "}
            <input
              type="date"
              className="fm-input"
              value={customStart}
              onChange={(e) => onChangeStart(e.target.value)}
              style={{ width: "auto", padding: "3px 8px", fontSize: "11.5px", marginLeft: "4px" }}
            />
          </label>
          <label className="mono" style={{ fontSize: "10.5px", color: "var(--text-muted)" }}>
            TO{" "}
            <input
              type="date"
              className="fm-input"
              value={customEnd}
              onChange={(e) => onChangeEnd(e.target.value)}
              style={{ width: "auto", padding: "3px 8px", fontSize: "11.5px", marginLeft: "4px" }}
            />
          </label>
        </div>
      )}
    </div>
  );
}
