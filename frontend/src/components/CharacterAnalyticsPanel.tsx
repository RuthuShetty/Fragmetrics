import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Clock, GripVertical, ShieldAlert } from "lucide-react";
import type { AnalyticsOverviewResponse, CharacterStatRow } from "../types/dataset";
import "./CharacterAnalyticsPanel.tsx.css";

const PANEL_WIDTH_STORAGE_KEY = "fragmetrics_agent_telemetry_width";
const MIN_PANEL_WIDTH = 280;
const DEFAULT_PANEL_WIDTH = 380;
const MAX_PANEL_WIDTH = 650;

function readSavedPanelWidth(): number {
  try {
    const raw = localStorage.getItem(PANEL_WIDTH_STORAGE_KEY);
    if (!raw) return DEFAULT_PANEL_WIDTH;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_PANEL_WIDTH;
    return Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH, Math.round(parsed)));
  } catch {
    return DEFAULT_PANEL_WIDTH;
  }
}

function CharacterPortrait({
  row,
  size = "md",
}: {
  row: CharacterStatRow;
  size?: "md" | "sm";
}) {
  const [broken, setBroken] = useState(false);
  const cls = size === "md" ? "char-avatar" : "char-avatar-sm";

  if (!row.image_url || broken) {
    return (
      <span className={`${cls} char-avatar-fallback`} title={row.name}>
        {row.name.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={row.image_url}
      alt={row.name}
      className={cls}
      loading="eager"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
    />
  );
}

export function CharacterAnalyticsPanel({
  data,
}: {
  data?: AnalyticsOverviewResponse["character_analytics"];
}) {
  const [showAllAgents, setShowAllAgents] = useState(false);

  if (!data) return null;

  if (!data.available || !data.top_character) {
    return (
      <aside className="char-sticky-panel" data-testid="agent-telemetry-panel" aria-label={`${data.entity_label} Telemetry`}>
        <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", fontWeight: 700 }}>
          {data.entity_label.toUpperCase()} TELEMETRY
        </div>
        <div className="fm-panel-elevated" style={{ padding: "12px", fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.5, display: "grid", gap: "6px" }}>
          <ShieldAlert size={15} color="var(--status-warn)" />
          <div>{data.playtime_reason}</div>
          {data.unrecognised_characters.length > 0 && (
            <div className="mono" style={{ fontSize: "11px", color: "var(--status-warn)", borderTop: "1px solid var(--border-subtle)", paddingTop: "6px", wordBreak: "break-word" }}>
              Flagged non-{data.entity_label.toLowerCase()} values excluded: {data.unrecognised_characters.slice(0, 8).join(", ")}
              {data.unrecognised_characters.length > 8 ? ` (+${data.unrecognised_characters.length - 8} more)` : ""}
            </div>
          )}
        </div>
      </aside>
    );
  }

  const top = data.top_character;
  const visibleChars = showAllAgents ? data.characters : data.characters.slice(0, 6);

  return (
    <aside className="char-sticky-panel" data-testid="agent-telemetry-panel" aria-label={`${data.entity_label} Telemetry`}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
        <span className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", fontWeight: 700 }}>
          {data.entity_label.toUpperCase()} TELEMETRY
        </span>
        <span className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>
          {data.characters.length} VERIFIED
        </span>
      </div>

      {/* Flagged non-agent values warning (if any tournament/event labels were excluded) */}
      {data.unrecognised_characters.length > 0 && (
        <div
          data-testid="agent-telemetry-warning"
          className="fm-panel-elevated"
          style={{
            padding: "9px 11px",
            borderLeft: "2px solid var(--status-warn)",
            display: "grid",
            gap: "4px",
            fontSize: "11.5px",
            color: "var(--status-warn)",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "6px", fontWeight: 600 }}>
            <ShieldAlert size={13} />
            <span>
              Excluded {data.excluded_selections ?? data.unrecognised_characters.length} non-agent entry/entries
            </span>
          </div>
          <div className="mono" style={{ fontSize: "10.5px", color: "var(--text-secondary)", lineHeight: 1.4, wordBreak: "break-word" }}>
            Only verified VALORANT agents are analysed. Flagged for review:{" "}
            {data.unrecognised_characters.slice(0, 5).join(", ")}
            {data.unrecognised_characters.length > 5 ? ` (+${data.unrecognised_characters.length - 5} more)` : ""}
          </div>
        </div>
      )}

      {/* Highlighted Top-Played Verified Agent */}
      <div className="char-top-card">
        <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
          <CharacterPortrait row={top} size="md" />
          <div style={{ minWidth: 0 }}>
            <div className="mono" style={{ fontSize: "10px", color: "var(--game-primary)" }}>
              MOST PLAYED {data.entity_label.toUpperCase()}
            </div>
            <div className="display-font" style={{ fontSize: "17px", fontWeight: 700, overflowWrap: "anywhere" }}>
              {top.name}
            </div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
              {top.role}
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(105px, 1fr))", gap: "8px", borderTop: "1px solid var(--border-subtle)", paddingTop: "8px" }}>
          <div>
            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>SELECTIONS</div>
            <div className="mono" style={{ fontSize: "13.5px", fontWeight: 700 }}>
              {top.selections} ({top.selection_pct}%)
            </div>
          </div>
          <div>
            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>MATCHES</div>
            <div className="mono" style={{ fontSize: "13.5px", fontWeight: 700 }}>{top.matches}</div>
          </div>
          <div>
            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>AGENT K/D</div>
            <div className="mono" style={{ fontSize: "13.5px", fontWeight: 700 }}>
              {top.kd !== null ? top.kd.toFixed(2) : "—"}
            </div>
          </div>
          <div>
            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>WIN RATE</div>
            <div className="mono" style={{ fontSize: "13.5px", fontWeight: 700, color: top.win_rate !== null && top.win_rate >= 50 ? "var(--status-good)" : undefined }}>
              {top.win_rate !== null ? `${top.win_rate}%` : "N/A"}
            </div>
          </div>
          <div>
            <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>PLAYTIME</div>
            <div className="mono" style={{ fontSize: "13px", fontWeight: 700 }}>
              {top.hours_played !== null ? `${top.hours_played}h` : "Unavailable"}
            </div>
          </div>
        </div>
      </div>

      {/* Playtime Support Notice */}
      <div className="mono" style={{ fontSize: "10.5px", color: data.playtime_supported ? "var(--text-muted)" : "var(--status-warn)", display: "flex", gap: "6px", alignItems: "flex-start", lineHeight: 1.4 }}>
        <Clock size={12} style={{ flexShrink: 0, marginTop: "2px" }} />
        <span>{data.playtime_reason}</span>
      </div>

      {/* Ranked Verified Agent Breakdown (zero decorative progress bars) */}
      <div style={{ display: "grid", gap: "6px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>
            VERIFIED {data.entity_label.toUpperCase()} SELECTIONS ({data.characters.length})
          </span>
          {data.characters.length > 6 && (
            <button
              type="button"
              className="mono"
              onClick={() => setShowAllAgents((v) => !v)}
              style={{
                background: "none",
                border: "none",
                padding: 0,
                fontSize: "10.5px",
                color: "var(--game-hover)",
                cursor: "pointer",
              }}
            >
              {showAllAgents ? "Show Top 6 ↑" : `View All (${data.characters.length}) ↓`}
            </button>
          )}
        </div>

        {visibleChars.map((c) => (
          <div key={c.raw_name} className="char-row">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0, flex: "1 1 130px" }}>
                <CharacterPortrait row={c} size="sm" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: "12.5px", fontWeight: 600, overflowWrap: "anywhere" }}>
                    {c.name}
                  </div>
                  <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>
                    {c.role} · {c.matches} {c.matches === 1 ? "match" : "matches"}
                    {c.hours_played !== null ? ` · ${c.hours_played}h` : ""}
                  </div>
                </div>
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div className="mono" style={{ fontSize: "11.5px", fontWeight: 700 }}>
                  {c.selection_pct}% pick
                  {c.kd !== null ? ` · ${c.kd.toFixed(2)} K/D` : ""}
                </div>
                {c.win_rate !== null && (
                  <div className="mono" style={{ fontSize: "10px", color: c.win_rate >= 50 ? "var(--status-good)" : "var(--text-secondary)" }}>
                    {c.win_rate}% WR
                  </div>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </aside>
  );
}

/**
 * Right-anchored horizontally resizable workspace wrapper for Agent Telemetry.
 * Desktop: draggable left-edge separator handle (`col-resize`) constrained smoothly between 280px and min(650px, 50% parent).
 * Mobile (<= 1060px): stacks vertically with an explicit collapsible drawer toggle.
 */
export function TelemetrySplitLayout({
  data,
  children,
}: {
  data?: AnalyticsOverviewResponse["character_analytics"];
  children: ReactNode;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [panelWidth, setPanelWidth] = useState<number>(readSavedPanelWidth);
  const [dragging, setDragging] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.matchMedia("(max-width: 1060px)").matches : false
  );
  const [mobileOpen, setMobileOpen] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(max-width: 1060px)");
    const sync = () => setIsMobile(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(panelWidth));
    } catch {
      // ignore storage quota errors
    }
  }, [panelWidth]);

  if (!data) {
    return <div style={{ display: "grid", gap: "14px", minWidth: 0 }}>{children}</div>;
  }

  const startResize = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (isMobile) return;
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = panelWidth;
    const parentWidth = containerRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    const dynamicMax = Math.min(MAX_PANEL_WIDTH, Math.max(MIN_PANEL_WIDTH + 60, Math.floor(parentWidth * 0.5)));

    setDragging(true);
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (ev: PointerEvent) => {
      const deltaLeft = startX - ev.clientX;
      const clamped = Math.min(dynamicMax, Math.max(MIN_PANEL_WIDTH, Math.round(startWidth + deltaLeft)));
      setPanelWidth(clamped);
    };

    const stop = () => {
      setDragging(false);
      document.body.style.userSelect = "";
      document.body.style.cursor = "";
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  };

  return (
    <div
      ref={containerRef}
      className={`char-analytics-layout ${isMobile ? "is-mobile" : "is-desktop"}`}
    >
      <div className="char-main-column">{children}</div>

      {isMobile ? (
        <div className="fm-panel" style={{ padding: "12px 14px", display: "grid", gap: "10px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
            <span className="mono" style={{ fontSize: "11px", color: "var(--game-primary)", fontWeight: 700 }}>
              {data.entity_label.toUpperCase()} TELEMETRY DRAWER
            </span>
            <button
              type="button"
              className="fm-btn"
              onClick={() => setMobileOpen((v) => !v)}
              style={{ fontSize: "11px", padding: "4px 10px" }}
            >
              {mobileOpen ? (
                <>
                  Hide Panel <ChevronUp size={13} />
                </>
              ) : (
                <>
                  Show Panel <ChevronDown size={13} />
                </>
              )}
            </button>
          </div>
          {mobileOpen && <CharacterAnalyticsPanel data={data} />}
        </div>
      ) : (
        <div
          className="char-resizable-aside"
          style={{ width: `${panelWidth}px` }}
        >
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize Agent Telemetry panel"
            aria-valuemin={MIN_PANEL_WIDTH}
            aria-valuemax={MAX_PANEL_WIDTH}
            aria-valuenow={panelWidth}
            tabIndex={0}
            data-testid="agent-telemetry-resizer"
            className={`char-resize-handle ${dragging ? "is-dragging" : ""}`}
            onPointerDown={startResize}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setPanelWidth((w) => Math.min(MAX_PANEL_WIDTH, w + 24));
              if (e.key === "ArrowRight") setPanelWidth((w) => Math.max(MIN_PANEL_WIDTH, w - 24));
            }}
            title="Drag horizontally to resize Agent Telemetry"
          >
            <span className="char-resize-grip">
              <GripVertical size={12} />
            </span>
          </div>
          <CharacterAnalyticsPanel data={data} />
        </div>
      )}
    </div>
  );
}
