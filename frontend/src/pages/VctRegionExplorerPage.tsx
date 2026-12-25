import { useEffect, useState } from "react";
import { ExternalLink, Globe2, ShieldCheck } from "lucide-react";
import { GameLogo } from "../components/GameEmblem";
import { ScrollSection } from "../components/ScrollReveal";
import { VCT_REGION_LOGOS } from "../config/games";
import { fetchVctRegions, type VctRegionGroup } from "../services/api";

const REGION_ORDER: Array<"americas" | "cn" | "emea" | "pacific"> = [
  "americas",
  "cn",
  "emea",
  "pacific",
];

export default function VctRegionExplorerPage() {
  const [regions, setRegions] = useState<VctRegionGroup[]>([]);
  const [directoryUrl, setDirectoryUrl] = useState(
    "https://valorantesports.com/en-GB/partner-teams"
  );
  const [selectedId, setSelectedId] = useState<"americas" | "cn" | "emea" | "pacific">("americas");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    fetchVctRegions(ctrl.signal)
      .then((res) => {
        setRegions(res.regions);
        setDirectoryUrl(res.directory_source_url);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Unable to load VCT partner regions.");
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, []);

  const orderedRegions = REGION_ORDER.map((rid) =>
    regions.find((r) => r.region_id === rid)
  ).filter((r): r is VctRegionGroup => Boolean(r));

  const activeRegion = orderedRegions.find((r) => r.region_id === selectedId) ?? null;

  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId="valorant" size={36} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              OFFICIAL VCT PARTNER DIRECTORY // 4 INTERNATIONAL LEAGUES
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 4px", fontSize: "22px" }}>
              VCT Region Explorer
            </h1>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)" }}>
              Select a VCT international territory below to inspect all verified official partner
              organizations and visit their individual official team pages.
            </p>
          </div>
        </div>

        <a
          href={directoryUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="fm-btn"
          style={{ fontSize: "12px" }}
        >
          <Globe2 size={14} /> Official Partner Directory <ExternalLink size={12} />
        </a>
      </header>

      {error && (
        <div role="alert" className="fm-panel" style={{ padding: "14px", borderColor: "var(--status-bad)", color: "var(--status-bad)" }}>
          {error}
        </div>
      )}

      {/* 4 Horizontally Aligned Prominent Regional Selector Buttons */}
      <ScrollSection>
        <div
          role="group"
          aria-label="VCT international regions"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "12px",
          }}
        >
          {(orderedRegions.length > 0
            ? orderedRegions
            : REGION_ORDER.map((id) => ({
                region_id: id,
                region_name:
                  id === "americas"
                    ? "VCT AMERICAS"
                    : id === "cn"
                      ? "VCT CN"
                      : id === "emea"
                        ? "VCT EMEA"
                        : "VCT PACIFIC",
                region_short: id.toUpperCase(),
                accent_color:
                  id === "americas"
                    ? "#FF8A2B"
                    : id === "cn"
                      ? "#E13B45"
                      : id === "emea"
                        ? "#BAFF38"
                        : "#00F5DC",
                teams: [],
              }))
          ).map((reg) => {
            const active = reg.region_id === selectedId;
            return (
              <button
                key={reg.region_id}
                type="button"
                aria-pressed={active}
                onClick={() => setSelectedId(reg.region_id)}
                className="fm-panel fm-clickable-card"
                style={{
                  padding: "16px 14px",
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "10px",
                  textAlign: "center",
                  background: active
                    ? `linear-gradient(180deg, ${reg.accent_color}20 0%, var(--bg-surface) 82%)`
                    : "var(--bg-surface)",
                  borderColor: active ? reg.accent_color : "var(--border-subtle)",
                  boxShadow: active ? `inset 0 0 0 1px ${reg.accent_color}` : undefined,
                  color: "var(--text-primary)",
                }}
              >
                <img
                  src={VCT_REGION_LOGOS[reg.region_id]}
                  alt={`${reg.region_name} official logo`}
                  loading="eager"
                  style={{
                    width: "74px",
                    height: "74px",
                    objectFit: "contain",
                    borderRadius: "6px",
                    background: "#000000",
                    padding: "4px",
                  }}
                />
                <div>
                  <div
                    className="display-font"
                    style={{ fontSize: "15px", fontWeight: 700, letterSpacing: "0.04em" }}
                  >
                    {reg.region_name}
                  </div>
                  <div
                    className="mono"
                    style={{
                      fontSize: "10.5px",
                      color: active ? reg.accent_color : "var(--text-muted)",
                      marginTop: "3px",
                    }}
                  >
                    {active ? "SELECTED LEAGUE" : `${reg.teams.length || 8} PARTNER TEAMS`}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </ScrollSection>

      {/* Active Region Teams Grid — Only Selected Region Visible */}
      <ScrollSection key={selectedId}>
        {loading && !activeRegion ? (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: "12px" }}>
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="fm-skeleton" style={{ height: "150px" }} />
            ))}
          </div>
        ) : activeRegion ? (
          <section
            key={activeRegion.region_id}
            className="fm-panel"
            aria-label={`${activeRegion.region_name} partner teams`}
            style={{ padding: "18px", display: "grid", gap: "14px" }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", borderBottom: "1px solid var(--border-subtle)", paddingBottom: "10px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
                <img
                  src={VCT_REGION_LOGOS[activeRegion.region_id]}
                  alt={activeRegion.region_name}
                  style={{ width: 28, height: 28, objectFit: "contain", borderRadius: "4px", background: "#000" }}
                />
                <div>
                  <div
                    className="mono"
                    style={{
                      fontSize: "10.5px",
                      color: activeRegion.accent_color,
                      textShadow: `0 0 10px ${activeRegion.accent_color}55`,
                    }}
                  >
                    ACTIVE TERRITORY // {activeRegion.region_name}
                  </div>
                  <h2 className="display-font" style={{ margin: 0, fontSize: "18px" }}>
                    {activeRegion.teams.length} Verified Partner Teams
                  </h2>
                </div>
              </div>
              <span className="fm-tag" style={{ boxShadow: "var(--glow-good)" }}>
                <ShieldCheck size={12} color="var(--status-good)" /> Verified{" "}
                {activeRegion.teams[0]?.last_verified ?? "2026-12-09"}
              </span>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: "12px",
              }}
            >
              {activeRegion.teams.map((team) => (
                <article
                  key={team.team_id}
                  className="fm-panel-elevated fm-clickable-card"
                  style={{
                    padding: "16px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: "12px",
                    borderTop: `2px solid ${activeRegion.accent_color}`,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                    <img
                      src={team.official_logo}
                      alt={`${team.team_name} official logo`}
                      loading="eager"
                      referrerPolicy="no-referrer"
                      style={{
                        width: 46,
                        height: 46,
                        objectFit: "contain",
                        borderRadius: "6px",
                        background: "#0d0f14",
                        border: "1px solid var(--border-strong)",
                        padding: "4px",
                        flexShrink: 0,
                      }}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div className="mono" style={{ fontSize: "10px", color: activeRegion.accent_color }}>
                        {team.team_abbreviation} · {activeRegion.region_name}
                      </div>
                      <h3
                        className="display-font"
                        style={{
                          margin: "2px 0 0",
                          fontSize: "16px",
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        }}
                      >
                        {team.team_name}
                      </h3>
                    </div>
                  </div>

                  <a
                    href={team.official_team_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="fm-btn"
                    style={{ width: "100%", fontSize: "12px", justifyContent: "space-between" }}
                  >
                    <span>Official Team Page</span>
                    <ExternalLink size={13} />
                  </a>
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </ScrollSection>
    </div>
  );
}
