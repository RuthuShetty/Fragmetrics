import { useEffect, useMemo, useState } from "react";
import { Award, ExternalLink, RotateCcw, Trophy } from "lucide-react";
import loudHeroImg from "../assets/esports/loud-champions-hero.jpg";
import {
  fetchVctChampionships,
  type ChampionshipWinnerRecord,
} from "../services/api";
import { GameLogo } from "../components/GameEmblem";
import { SafeMedia } from "../components/SafeMedia";
import { ScrollSection } from "../components/ScrollReveal";
import "./ChampionshipHistoryPage.css";

const LOUD_OFFICIAL_LOGO = "https://static.lolesports.com/teams/1644060140569_LOUDGreen.png";
const LOUD_OFFICIAL_URL = "https://valorantesports.com/en-GB/teams/loud";

export default function ChampionshipHistoryPage() {
  const [championsData, setChampionsData] = useState<ChampionshipWinnerRecord[]>([]);
  const [regions, setRegions] = useState<string[]>(["Americas", "EMEA", "Pacific", "China"]);
  const [years, setYears] = useState<number[]>([2026, 2025, 2024, 2022]);
  const [championsStatus, setChampionsStatus] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [yearFilter, setYearFilter] = useState("");
  const [regionFilter, setRegionFilter] = useState("");
  const [levelFilter, setLevelFilter] = useState("");

  useEffect(() => {
    const ctrl = new AbortController();
    setLoading(true);
    setError(null);
    fetchVctChampionships(
      {
        region: regionFilter || undefined,
        year: yearFilter || undefined,
        level: levelFilter || undefined,
      },
      ctrl.signal
    )
      .then((res) => {
        setChampionsData(res.champions);
        setRegions(res.regions);
        setYears(res.years);
        setChampionsStatus(res.champions_status);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Failed loading championship records");
      })
      .finally(() => setLoading(false));
    return () => ctrl.abort();
  }, [regionFilter, yearFilter, levelFilter]);

  const champions = useMemo<ChampionshipWinnerRecord[]>(
    () => [...championsData].sort((a, b) => b.year - a.year),
    [championsData]
  );

  const featuredRecord = useMemo(
    () => championsData.find((c) => c.id === "vct-2026-champs") ?? null,
    [championsData]
  );

  return (
    <div className="champ-page fm-page">
      {/* Prominent LOUD World Champion Hero Section */}
      <ScrollSection>
        <section className="loud-hero" aria-label="Featured VCT World Champion LOUD">
          <img
            src={loudHeroImg}
            alt="LOUD celebrating with the VALORANT Champions trophy"
            className="loud-hero-img"
            loading="eager"
          />
          <div className="loud-hero-scrim" />

          <div className="loud-hero-content">
            <div className="loud-hero-left">
              <div className="loud-hero-meta">
                <span
                  className="fm-tag"
                  style={{
                    borderColor: "var(--game-hover)",
                    color: "var(--game-hover)",
                    background: "rgba(10, 14, 18, 0.86)",
                    boxShadow: "var(--glow-teal)",
                    textShadow: "var(--glow-text-teal)",
                    fontWeight: 700,
                  }}
                >
                  <Trophy size={12} /> WORLD CHAMPION
                </span>
                <span
                  className="fm-tag"
                  style={{
                    borderColor: "rgba(255,255,255,0.22)",
                    color: "#f4f4f5",
                    background: "rgba(10, 14, 18, 0.78)",
                  }}
                >
                  <GameLogo gameId="valorant" size={13} />
                  {featuredRecord?.competition_name ?? "VALORANT Champions 2026 (Shanghai)"}
                </span>
                <span className="mono" style={{ fontSize: "11px", color: "#d4d4d8" }}>
                  AMERICAS · 2022 &amp; 2026
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: "14px", marginTop: "4px" }}>
                <SafeMedia
                  src={featuredRecord?.team_logo_url ?? LOUD_OFFICIAL_LOGO}
                  alt="LOUD official logo"
                  fallback="LOUD"
                  size={56}
                />
                <div>
                  <h1
                    className="display-font"
                    style={{ margin: 0, fontSize: "clamp(1.9rem, 3.4vw, 2.7rem)", color: "#ffffff", lineHeight: 1.02 }}
                  >
                    LOUD
                  </h1>
                  <div className="mono" style={{ fontSize: "12px", color: "#86efac", marginTop: "4px" }}>
                    LATEST WORLD TITLE: VALORANT CHAMPIONS 2026 (SHANGHAI) · 3–1 VS TEAM VITALITY
                  </div>
                </div>
              </div>

              <p style={{ margin: 0, fontSize: "13px", color: "#d4d4d8", lineHeight: 1.55 }}>
                First organization to claim two VALORANT World Championships (2022 Istanbul &amp;
                2026 Shanghai). Photograph captures LOUD lifting their Champions 2022 trophy in
                Istanbul (3–1 vs OpTic Gaming).
              </p>
            </div>

            <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
              <a
                href={featuredRecord?.source_url ?? LOUD_OFFICIAL_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="fm-btn fm-btn-crimson"
                style={{ fontSize: "12px" }}
              >
                Official LOUD Team Page <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </section>
      </ScrollSection>

      {/* Hall of Fame Header & Filters */}
      <ScrollSection>
        <div className="champ-filters">
          <div>
            <div className="mono" style={{ fontSize: "10px", color: "var(--game-primary)", marginBottom: "3px" }}>
              VCT HALL OF FAME
            </div>
            <div className="display-font" style={{ fontSize: "18px", fontWeight: 700 }}>
              Championship Winner Ledger
            </div>
          </div>

          <div>
            <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
              YEAR
            </label>
            <select
              className="mono fm-select"
              aria-label="Filter championships by year"
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
            >
              <option value="">All Verified Years</option>
              {years.map((y) => (
                <option key={y} value={String(y)}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
              REGION
            </label>
            <select
              className="fm-select"
              aria-label="Filter championships by region"
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
            >
              <option value="">All VCT Regions</option>
              {regions.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "4px" }}>
              TOURNAMENT LEVEL
            </label>
            <select
              className="fm-select"
              aria-label="Filter by tournament tier"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value)}
            >
              <option value="">All Tiers</option>
              <option value="World Championship">World Championship</option>
              <option value="International">International</option>
              <option value="Regional">Regional</option>
            </select>
          </div>

          {(yearFilter || regionFilter || levelFilter) && (
            <button
              type="button"
              className="fm-btn"
              onClick={() => {
                setYearFilter("");
                setRegionFilter("");
                setLevelFilter("");
              }}
            >
              <RotateCcw size={13} /> Reset Filters
            </button>
          )}
        </div>
      </ScrollSection>

      {error && (
        <div role="alert" className="fm-panel" style={{ padding: "14px", borderColor: "var(--status-bad)", color: "var(--status-bad)" }}>
          {error}
        </div>
      )}

      {/* Remaining Verified Championship History Grid */}
      <ScrollSection>
        {loading && championsData.length === 0 ? (
          <div className="champ-hof-grid">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="fm-skeleton" style={{ height: "148px" }} />
            ))}
          </div>
        ) : champions.length === 0 ? (
          <div className="fm-panel" style={{ padding: "28px", textAlign: "center", color: "var(--text-secondary)" }}>
            {championsStatus || "No verified VCT championship records match these filters."}
          </div>
        ) : (
          <div className="champ-hof-grid" aria-label="Verified VCT championship history cards">
            {champions.map((c) => {
              const levelColor =
                c.level === "World Championship"
                  ? "var(--status-good)"
                  : c.level === "International"
                    ? "var(--user-accent)"
                    : "var(--text-secondary)";
              return (
                <article
                  key={c.id}
                  className="champ-hof-card"
                  style={{
                    borderTop:
                      c.level === "World Championship"
                        ? "2px solid var(--status-good)"
                        : c.level === "International"
                          ? "2px solid var(--user-accent)"
                          : undefined,
                    boxShadow:
                      c.level === "World Championship"
                        ? "var(--glow-good)"
                        : c.level === "International"
                          ? "var(--user-accent-glow)"
                          : undefined,
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px" }}>
                    <span
                      className="fm-tag"
                      style={{
                        borderColor: levelColor,
                        color: levelColor,
                        textShadow:
                          c.level === "World Championship"
                            ? "var(--glow-text-good)"
                            : c.level === "International"
                              ? "var(--glow-text-red)"
                              : undefined,
                      }}
                    >
                      <Award size={11} />
                      {c.level.toUpperCase()}
                    </span>
                    <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
                      {c.year} · {c.region}
                    </span>
                  </div>

                  <div className="display-font" style={{ fontSize: "15px", fontWeight: 700 }}>
                    {c.competition_name}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "10px",
                      borderTop: "1px solid var(--border-subtle)",
                      paddingTop: "10px",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "10px", minWidth: 0 }}>
                      <SafeMedia
                        src={c.team_logo_url}
                        alt={`${c.winning_team_name} logo`}
                        fallback={c.winning_team_name}
                        size={38}
                      />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: "14px", fontWeight: 700 }}>{c.winning_team_name}</div>
                        <div className="mono" style={{ fontSize: "11px", color: "var(--text-secondary)" }}>
                          {c.final_result}
                        </div>
                      </div>
                    </div>

                    <a
                      href={c.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Official team page for ${c.winning_team_name}`}
                      style={{ color: "var(--text-muted)", flexShrink: 0 }}
                    >
                      <ExternalLink size={13} />
                    </a>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </ScrollSection>
    </div>
  );
}
