import { type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Award,
  BarChart3,
  Database,
  Globe2,
  ShieldCheck,
  TrendingUp,
  Workflow,
} from "lucide-react";
import { motion } from "framer-motion";
import { useTheme } from "../theme/ThemeProvider";
import { useAuth } from "../state/AuthContext";
import { FragmetricsLogo, GameLogo } from "../components/GameEmblem";
import { VantaBackdrop } from "../components/VantaBackdrop";
import cloveHeroImg from "../assets/clove-hero.png";
import "./LandingPage.css";

const WORKFLOW_STEPS = [
  { step: "01", title: "UPLOAD & EXTRACT", detail: "Ingest CSV or multi-sheet XLSX VALORANT match logs with validation & profiling." },
  { step: "02", title: "CLEAN & VALIDATE", detail: "Preview duplicates, negative bounds, map aliases, and agent standardisation without silent data loss." },
  { step: "03", title: "TRANSFORM & LOAD", detail: "Normalise MATCH, PLAYER, and PERFORMANCE schemas and load PostgreSQL where configured." },
  { step: "04", title: "INTELLIGENCE", detail: "Track K/D, KDA, rolling win rate, statistical variance, outliers, and agent/map performance." },
  { step: "05", title: "EXPORT REPORTS", detail: "Download clean CSV, standardised Excel workbooks, quality audits, and PDF intelligence reports." },
];

function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  const { reducedMotion } = useTheme();
  if (reducedMotion) return <>{children}</>;
  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.16 }}
      transition={{ duration: 0.42, delay, ease: "easeOut" }}
    >
      {children}
    </motion.div>
  );
}

export default function LandingPage() {
  const { session } = useAuth();

  const authAwareTarget = (path: string) =>
    session ? path : `/login?next=${encodeURIComponent(path)}`;

  const scrollToDiscover = () => {
    document.getElementById("what-is-fragmetrics")?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div className="landing-root">
      <header className="landing-nav">
        <Link to="/" className="landing-brand" title="Ruthu's cat Kuro!!">
          <FragmetricsLogo size={36} />
          <span>FRAGMETRICS</span>
        </Link>

        <nav className="landing-nav-links" aria-label="Landing sections">
          <a href="#vct-ecosystem">Analytics</a>
          <a href="#what-is-fragmetrics">Platform</a>
          <a href="#how-it-works">ETL Pipeline</a>
          <a href="#pro-showcase">VCT Esports</a>
        </nav>
      </header>

      {/* Hero Section: Left-aligned content group + right-side transparent Clove artwork */}
      <section className="landing-hero">
        <VantaBackdrop />
        <div className="landing-hero-inner">
          <div className="landing-hero-copy">
            <div className="landing-eyebrow">
              <GameLogo gameId="valorant" size={16} />
              <span>VALORANT // HOME</span>
            </div>

            <h1 className="landing-h1">
              EVERY FRAG COUNTS.{" "}
              <span className="landing-h1-accent">EVERY STAT MATTERS.</span>
            </h1>

            <p className="landing-lead">
              A full-stack VALORANT performance intelligence and data engineering platform. Upload
              your match CSV or Excel logs, trace the 9-stage ETL pipeline, uncover statistical
              consistency trends, and explore official VCT circuits.
            </p>

            <div className="landing-cta-row">
              <Link
                to="/login?next=%2Fapp%2Fpersonal-analytics"
                className="fm-btn fm-btn-primary"
                style={{ padding: "11px 18px" }}
              >
                EXPLORE ANALYTICS
                <ArrowRight size={15} />
              </Link>
              <button
                type="button"
                onClick={scrollToDiscover}
                className="fm-btn"
                style={{ padding: "11px 18px" }}
              >
                DISCOVER THE PLATFORM
              </button>
            </div>
          </div>

          <div className="landing-hero-artwork">
            <img
              src={cloveHeroImg}
              alt="Clove — VALORANT"
              className="landing-clove-img"
            />
          </div>
        </div>
      </section>

      {/* Core Platform Pillars */}
      <section id="vct-ecosystem" className="landing-section">
        <Reveal>
          <div className="landing-section-label">01 // CORE INTELLIGENCE SUITE</div>
          <h2 className="landing-h2">Personal Telemetry, Data Engineering &amp; VCT Context.</h2>
          <p className="landing-sub">
            Black-first analytical workspace combining personal CSV/XLSX telemetry ingestion,
            transparent ETL lineage, statistical performance intelligence, and VCT championship history.
          </p>
        </Reveal>

        <div className="three-col-grid">
          <Link to={authAwareTarget("/app/personal-analytics")} className="fm-panel fm-clickable-card" style={{ padding: "20px", display: "grid", gap: "8px" }}>
            <Activity size={18} color="var(--game-primary)" />
            <h3 className="display-font" style={{ fontSize: "16px", margin: "4px 0 0" }}>
              Personal Analytics
            </h3>
            <p style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.5, margin: 0 }}>
              Upload CSV or XLSX match logs, inspect column data quality, confirm semantic mappings,
              and explore interactive KPI &amp; agent telemetry.
            </p>
          </Link>
          <Link to={authAwareTarget("/app/pipeline")} className="fm-panel fm-clickable-card" style={{ padding: "20px", display: "grid", gap: "8px" }}>
            <Workflow size={18} color="var(--game-hover)" />
            <h3 className="display-font" style={{ fontSize: "16px", margin: "4px 0 0" }}>
              Data Engineering Pipeline
            </h3>
            <p style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.5, margin: 0 }}>
              Observe all 9 ETL stages from Extract to PostgreSQL Load with dry-run cleaning previews,
              schema standardisation, and real file exports.
            </p>
          </Link>
          <Link to={authAwareTarget("/app/intelligence")} className="fm-panel fm-clickable-card" style={{ padding: "20px", display: "grid", gap: "8px" }}>
            <TrendingUp size={18} color="var(--status-good)" />
            <h3 className="display-font" style={{ fontSize: "16px", margin: "4px 0 0" }}>
              Performance Intelligence
            </h3>
            <p style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.5, margin: 0 }}>
              Evaluate rolling K/D &amp; win-rate curves, agent/map breakdowns, variance &amp; outlier
              diagnostics, and downloadable PDF &amp; Excel reports.
            </p>
          </Link>
        </div>
      </section>

      {/* What is FRAGMETRICS */}
      <section id="what-is-fragmetrics" className="landing-section">
        <Reveal>
          <div className="landing-section-label">02 // WHAT IS FRAGMETRICS</div>
          <h2 className="landing-h2">No Fabricated Metrics. Zero Silent Coercions.</h2>
          <p className="landing-sub">
            Missing values are never silently converted to zeros, small-sample insights report exact
            match counts, optional relational persistence and schema checks are built in, and email
            verification runs via real SMTP delivery.
          </p>
        </Reveal>
      </section>

      {/* How It Works */}
      <section id="how-it-works" className="landing-section">
        <Reveal>
          <div className="landing-section-label">03 // DATA ENGINEERING WORKFLOW</div>
          <h2 className="landing-h2">Upload, Standardise, Persist, and Export.</h2>
        </Reveal>

        <div className="pipeline-grid" style={{ marginTop: "28px" }}>
          {WORKFLOW_STEPS.map((item, idx) => (
            <Reveal key={item.step} delay={idx * 0.05}>
              <div className="pipeline-step">
                <div className="mono" style={{ fontSize: "12px", color: "var(--game-primary)", marginBottom: "10px" }}>
                  STAGE {item.step}
                </div>
                <div className="display-font" style={{ fontSize: "16px", fontWeight: 700, marginBottom: "6px" }}>
                  {item.title}
                </div>
                <p style={{ fontSize: "13px", color: "var(--text-secondary)", lineHeight: 1.5, margin: 0 }}>
                  {item.detail}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* VCT Esports Section */}
      <section id="pro-showcase" className="landing-section">
        <Reveal>
          <div className="two-col-grid" style={{ alignItems: "center" }}>
            <div>
              <div className="landing-section-label">04 // OFFICIAL VCT ECOSYSTEM</div>
              <h2 className="landing-h2">32 Official VCT Partner Teams &amp; Championship Ledger.</h2>
              <p className="landing-sub" style={{ marginBottom: "22px" }}>
                Browse VCT Americas, CN, EMEA, and Pacific partner portals alongside verified regional,
                Masters, and Champions winners from 2022 through 2026.
              </p>
              <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
                <Link to={authAwareTarget("/app/regions")} className="fm-btn fm-btn-primary">
                  <Globe2 size={15} />
                  Open VCT Regions
                </Link>
                <Link to={authAwareTarget("/app/championships")} className="fm-btn">
                  <Award size={15} />
                  Championship History
                </Link>
              </div>
            </div>

            <div className="fm-panel" style={{ padding: "18px", display: "grid", gap: "10px" }}>
              <div className="fm-panel-elevated" style={{ padding: "12px", display: "flex", gap: "10px", alignItems: "flex-start" }}>
                <BarChart3 size={16} color="var(--game-primary)" style={{ flexShrink: 0, marginTop: "2px" }} />
                <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                  <strong style={{ color: "var(--text-primary)" }}>Statistical Consistency &amp; Trends:</strong>{" "}
                  Rolling K/D trajectories, standard deviation, variance, and z-score anomaly checks.
                </div>
              </div>
              <div className="fm-panel-elevated" style={{ padding: "12px", display: "flex", gap: "10px", alignItems: "flex-start" }}>
                <Database size={16} color="var(--game-hover)" style={{ flexShrink: 0, marginTop: "2px" }} />
                <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                  <strong style={{ color: "var(--text-primary)" }}>Relational ETL &amp; Owner Isolation:</strong>{" "}
                  Saved user datasets stay isolated by authenticated account ID with full PostgreSQL schema migrations ready.
                </div>
              </div>
              <div className="fm-panel-elevated" style={{ padding: "12px", display: "flex", gap: "10px", alignItems: "flex-start" }}>
                <ShieldCheck size={16} color="var(--status-good)" style={{ flexShrink: 0, marginTop: "2px" }} />
                <div style={{ fontSize: "12.5px", color: "var(--text-secondary)" }}>
                  <strong style={{ color: "var(--text-primary)" }}>Official Partner Destinations:</strong>{" "}
                  Verified links straight to VCT partner organizations without scraping or third-party redirects.
                </div>
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* Footer */}
      <footer className="landing-footer">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "10px", color: "var(--text-primary)", fontWeight: 700, marginBottom: "8px" }}>
            <FragmetricsLogo size={30} />
            <span className="display-font">FRAGMETRICS</span>
          </div>
          <p style={{ margin: "0 0 8px", color: "var(--text-primary)", fontSize: "13px" }}>
            Every Frag Counts. Every Stat Matters.
          </p>
          <p style={{ margin: 0, fontSize: "12px", color: "var(--text-muted)", lineHeight: 1.55 }}>
            Independent VALORANT analytics, ETL pipeline &amp; VCT esports intelligence platform.
            Not affiliated with or endorsed by Riot Games.
          </p>
        </div>

        <div>
          <div className="mono" style={{ fontSize: "11px", color: "var(--text-primary)", marginBottom: "10px" }}>
            PLATFORM
          </div>
          <div style={{ display: "grid", gap: "6px" }}>
            <Link to={authAwareTarget("/app/personal-analytics")}>Personal Analytics</Link>
            <Link to={authAwareTarget("/app/pipeline")}>Data Engineering Pipeline</Link>
            <Link to={authAwareTarget("/app/intelligence")}>Performance Intelligence</Link>
            <Link to={authAwareTarget("/app/regions")}>VCT Regions</Link>
            <Link to={authAwareTarget("/app/championships")}>Championship History</Link>
            <Link to="/login">Log In / Guest</Link>
          </div>
        </div>

        <div>
          <div className="mono" style={{ fontSize: "11px", color: "var(--text-primary)", marginBottom: "10px" }}>
            GAME SCOPE
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", color: "var(--game-primary)", fontSize: "13px" }}>
            <GameLogo gameId="valorant" size={16} />
            <span>VALORANT — VCT</span>
          </div>
        </div>

        <div>
          <div className="mono" style={{ fontSize: "11px", color: "var(--text-primary)", marginBottom: "10px" }}>
            PROJECT
          </div>
          <p style={{ margin: "0 0 8px", fontSize: "12.5px", lineHeight: 1.5 }}>
            Built with React, TypeScript, ECharts &amp; Python FastAPI.
          </p>
          <a
            href="https://valorantesports.com/en-GB/partner-teams"
            target="_blank"
            rel="noopener noreferrer"
            className="mono"
            style={{ fontSize: "12px", color: "var(--user-accent)" }}
          >
            Official VCT Partner Directory →
          </a>
        </div>
      </footer>
    </div>
  );
}
