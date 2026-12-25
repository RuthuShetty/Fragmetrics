import { LogOut, Sparkles } from "lucide-react";

/**
 * Subtle, non-intrusive synthetic data indicator shown across analytics and ETL pages
 * whenever Demo Mode is active, paired with an optional Exit Demo Mode control.
 */
export function DemoModeBadge({
  onExit,
  exiting = false,
  compact = false,
}: {
  onExit?: () => void;
  exiting?: boolean;
  compact?: boolean;
}) {
  return (
    <div
      data-testid="demo-mode-badge"
      role="status"
      aria-live="polite"
      style={{
        display: "inline-flex",
        alignItems: "center",
        flexWrap: "wrap",
        gap: compact ? "6px" : "10px",
        padding: compact ? "4px 10px" : "5px 12px",
        borderRadius: "var(--radius-sm)",
        border: "1px solid rgba(209, 43, 55, 0.48)",
        background: "rgba(209, 43, 55, 0.1)",
      }}
    >
      <span
        className="mono"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: "6px",
          fontSize: "11px",
          fontWeight: 700,
          letterSpacing: "0.06em",
          color: "var(--game-primary)",
        }}
      >
        <Sparkles size={12} />
        DEMO MODE — SYNTHETIC DATA
      </span>

      {onExit && (
        <button
          type="button"
          data-testid="exit-demo-mode-btn"
          disabled={exiting}
          onClick={onExit}
          className="fm-btn"
          style={{
            fontSize: "10.5px",
            padding: "3px 9px",
            borderColor: "var(--border-strong)",
            background: "var(--bg-surface)",
          }}
        >
          <LogOut size={11} />
          {exiting ? "Exiting..." : "EXIT DEMO MODE"}
        </button>
      )}
    </div>
  );
}
