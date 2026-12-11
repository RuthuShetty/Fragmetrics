import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AlertCircle, AlertTriangle, ArrowRight, CheckCircle2, Search } from "lucide-react";
import { useDataset } from "../state/DatasetContext";
import { useTheme } from "../theme/ThemeProvider";
import { GAME_LIST, GAME_REGISTRY, isSupportedGameId, type GameId } from "../theme/tokens";
import {
  fetchCanonicalFields,
  processDataset,
  queryDatasetAnalytics,
  updateDatasetMapping,
  type CanonicalFieldDef,
} from "../services/api";
import { GameLogo } from "../components/GameEmblem";

const GRAINS = [
  { id: "match", label: "Match-level (1 row = 1 match)" },
  { id: "player_match", label: "Player-match-level (1 row = 1 player in 1 match)" },
  { id: "round", label: "Round-level (1 row = 1 round)" },
  { id: "event", label: "Event-level (1 row = 1 in-game event)" },
];

export default function MappingPage() {
  const { session, setSession, setAnalytics } = useDataset();
  const { setGameId, gameId } = useTheme();
  const navigate = useNavigate();

  const [canonicalFields, setCanonicalFields] = useState<CanonicalFieldDef[]>([]);
  const [confirmedGame, setConfirmedGame] = useState<string>(session?.confirmed_game ?? "valorant");
  const [confirmedGrain, setConfirmedGrain] = useState<string>(session?.confirmed_grain ?? "player_match");
  const [mappings, setMappings] = useState<Record<string, string | null>>(
    session?.confirmed_mappings ?? {}
  );
  const [roleOverrides, setRoleOverrides] = useState<Record<string, string | null>>(
    session?.role_overrides ?? {}
  );
  const [hsDenom, setHsDenom] = useState<string>(session?.headshot_denominator ?? "");
  const [durationUnit, setDurationUnit] = useState<string>(session?.duration_unit ?? "minutes");
  const [dropDuplicates, setDropDuplicates] = useState(false);
  const [coerceNegatives, setCoerceNegatives] = useState(false);
  const [colFilter, setColFilter] = useState("");
  const [onlyUnmappedOrLow, setOnlyUnmappedOrLow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchCanonicalFields()
      .then((res) => setCanonicalFields(res.fields))
      .catch(() => setCanonicalFields([]));
  }, []);

  useEffect(() => {
    if (!session) return;
    setConfirmedGame(session.confirmed_game);
    setConfirmedGrain(session.confirmed_grain);
    setMappings(session.confirmed_mappings);
    setRoleOverrides(session.role_overrides ?? {});
    setHsDenom(session.headshot_denominator ?? "");
    setDurationUnit(session.duration_unit ?? "minutes");
  }, [session?.dataset_id]);

  const filteredSuggestions = useMemo(() => {
    if (!session) return [];
    const q = colFilter.trim().toLowerCase();
    return session.mapping_suggestions.filter((s) => {
      if (q && !s.source_column.toLowerCase().includes(q)) return false;
      if (onlyUnmappedOrLow) {
        const current = mappings[s.source_column];
        if (current && s.confidence === "High") return false;
      }
      return true;
    });
  }, [session, colFilter, onlyUnmappedOrLow, mappings]);

  if (!session) {
    return (
      <div className="fm-page">
        <div className="fm-panel" style={{ padding: "28px" }}>
          <h2 className="display-font" style={{ marginTop: 0 }}>No Mapping Session Active</h2>
          <p style={{ color: "var(--text-secondary)", fontSize: "13.5px" }}>
            Upload a VALORANT CSV or XLSX file in Personal Analytics to inspect columns and
            configure manual mappings.
          </p>
          <Link to="/app/personal-analytics" className="fm-btn fm-btn-primary">
            Open Personal Analytics
          </Link>
        </div>
      </div>
    );
  }

  const mappedCount = Object.values(mappings).filter(Boolean).length;
  const ignoredCount = session.mapping_suggestions.length - mappedCount;

  const handleValidate = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateDatasetMapping(session.dataset_id, {
        confirmed_game: confirmedGame,
        confirmed_grain: confirmedGrain,
        confirmed_mappings: mappings,
        role_overrides: roleOverrides,
        headshot_denominator: hsDenom || null,
        duration_unit: durationUnit,
      });
      setSession(updated);
      if (isSupportedGameId(confirmedGame)) {
        setGameId(confirmedGame as GameId);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to save mapping");
    } finally {
      setSaving(false);
    }
  };

  const handleProcessAndLaunch = async () => {
    setSaving(true);
    setError(null);
    try {
      const updated = await updateDatasetMapping(session.dataset_id, {
        confirmed_game: confirmedGame,
        confirmed_grain: confirmedGrain,
        confirmed_mappings: mappings,
        role_overrides: roleOverrides,
        headshot_denominator: hsDenom || null,
        duration_unit: durationUnit,
      });
      if (isSupportedGameId(confirmedGame)) {
        setGameId(confirmedGame as GameId);
      }
      const processed = await processDataset(updated.dataset_id, {
        drop_duplicates: dropDuplicates,
        coerce_negatives_to_nan: coerceNegatives,
      });
      const targetGame = (isSupportedGameId(confirmedGame) ? confirmedGame : gameId) as GameId;
      setSession(processed, targetGame);
      const overview = await queryDatasetAnalytics(processed.dataset_id, {
        game_id: targetGame,
      });
      setAnalytics(overview, targetGame);
      navigate("/app/personal-analytics");
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Processing failed");
    } finally {
      setSaving(false);
    }
  };

  const bannerGame: GameId = isSupportedGameId(confirmedGame) ? (confirmedGame as GameId) : gameId;

  return (
    <div className="fm-page">
      <header className="fm-page-banner">
        <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
          <GameLogo gameId={bannerGame} size={34} />
          <div>
            <div className="mono" style={{ fontSize: "11px", color: "var(--game-primary)" }}>
              STAGE 05–08 // SCHEMA MAPPING &amp; CLEANING PREVIEW
            </div>
            <h1 className="display-font" style={{ margin: "2px 0 4px", fontSize: "22px" }}>
              Dataset Mapping &amp; Validation — {session.filename}
            </h1>
            <p style={{ margin: 0, fontSize: "13px", color: "var(--text-secondary)" }}>
              Original source columns remain untouched. Override ambiguous mappings or map
              unrecognised roles strictly to {bannerGame.toUpperCase()} roles.
            </p>
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button type="button" className="fm-btn" disabled={saving} onClick={() => void handleValidate()}>
            Re-Validate Rules
          </button>
          <button
            type="button"
            className="fm-btn fm-btn-primary"
            disabled={saving}
            onClick={() => void handleProcessAndLaunch()}
          >
            Apply Cleaning &amp; Open Dashboard
            <ArrowRight size={14} />
          </button>
        </div>
      </header>

      {/* Mapping Summary Counters */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: "10px" }}>
        <div className="fm-panel" style={{ padding: "12px 14px" }}>
          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>MAPPED FIELDS</div>
          <div className="mono" style={{ fontSize: "20px", fontWeight: 700, color: "var(--status-good)" }}>{mappedCount}</div>
        </div>
        <div className="fm-panel" style={{ padding: "12px 14px" }}>
          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>IGNORED COLUMNS</div>
          <div className="mono" style={{ fontSize: "20px", fontWeight: 700 }}>{ignoredCount}</div>
        </div>
        <div className="fm-panel" style={{ padding: "12px 14px" }}>
          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>BLOCKING ERRORS</div>
          <div className="mono" style={{ fontSize: "20px", fontWeight: 700, color: session.validation_errors.length ? "var(--status-bad)" : "var(--status-good)" }}>
            {session.validation_errors.length}
          </div>
        </div>
        <div className="fm-panel" style={{ padding: "12px 14px" }}>
          <div className="mono" style={{ fontSize: "10px", color: "var(--text-muted)" }}>WARNINGS</div>
          <div className="mono" style={{ fontSize: "20px", fontWeight: 700, color: session.validation_warnings.length ? "var(--status-warn)" : "var(--text-secondary)" }}>
            {session.validation_warnings.length}
          </div>
        </div>
      </div>

      {error && (
        <div role="alert" className="fm-panel" style={{ padding: "12px 14px", borderColor: "var(--status-bad)", color: "var(--status-bad)", fontSize: "13px" }}>
          {error}
        </div>
      )}

      {/* Game, Grain & Denominator Confirmation */}
      <div className="fm-panel" style={{ padding: "16px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "12px" }}>
        <div>
          <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "6px" }}>
            CONFIRMED GAME PROFILE
          </label>
          <select className="fm-select" value={confirmedGame} onChange={(e) => setConfirmedGame(e.target.value)}>
            {GAME_LIST.map((g) => (
              <option key={g.id} value={g.id}>{g.name}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "6px" }}>
            CONFIRMED DATASET GRAIN
          </label>
          <select className="fm-select" value={confirmedGrain} onChange={(e) => setConfirmedGrain(e.target.value)}>
            {GRAINS.map((g) => (
              <option key={g.id} value={g.id}>{g.label}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "6px" }}>
            HEADSHOT RATE DENOMINATOR
          </label>
          <select className="fm-select" value={hsDenom} onChange={(e) => setHsDenom(e.target.value)}>
            <option value="">Unconfirmed (locks HS% metric)</option>
            <option value="kills">headshots ÷ kills</option>
            <option value="shots_hit">headshots ÷ shots_hit</option>
            <option value="precomputed">Use mapped headshot_rate column (%)</option>
          </select>
        </div>

        <div>
          <label className="mono" style={{ display: "block", fontSize: "10px", color: "var(--text-muted)", marginBottom: "6px" }}>
            DURATION UNIT
          </label>
          <select className="fm-select" value={durationUnit} onChange={(e) => setDurationUnit(e.target.value)}>
            <option value="minutes">Minutes</option>
            <option value="seconds">Seconds</option>
          </select>
        </div>
      </div>

      {/* Validation Errors & Warnings */}
      {(session.validation_errors.length > 0 || session.validation_warnings.length > 0) && (
        <div style={{ display: "grid", gap: "8px" }}>
          {session.validation_errors.map((err, i) => (
            <div key={i} className="fm-panel" style={{ padding: "10px 14px", borderColor: "var(--status-bad)", display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
              <AlertCircle size={16} color="var(--status-bad)" style={{ flexShrink: 0 }} />
              <div>
                <strong style={{ color: "var(--status-bad)" }}>Blocking Error ({err.code}):</strong> {err.message}
              </div>
            </div>
          ))}
          {session.validation_warnings.map((w, i) => (
            <div key={i} className="fm-panel" style={{ padding: "10px 14px", borderColor: "var(--status-warn)", display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
              <AlertTriangle size={16} color="var(--status-warn)" style={{ flexShrink: 0 }} />
              <div>
                <strong style={{ color: "var(--status-warn)" }}>Warning ({w.code}):</strong> {w.message}
                {w.proposed_action && (
                  <span style={{ color: "var(--text-muted)" }}> — {w.proposed_action}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Explicit Role Validation & Manual Role Mapping */}
      {((session.unrecognised_roles && session.unrecognised_roles.length > 0) ||
        Object.keys(roleOverrides).length > 0) && (
        <div className="fm-panel" style={{ padding: "16px", borderColor: "var(--status-warn)" }}>
          <div className="mono" style={{ fontSize: "11px", color: "var(--status-warn)", marginBottom: "8px" }}>
            STRICT ROLE MAPPING ({confirmedGame.toUpperCase()} ALLOWED ROLES:{" "}
            {(isSupportedGameId(confirmedGame) ? GAME_REGISTRY[confirmedGame].roles : []).join(", ")})
          </div>
          <div style={{ display: "grid", gap: "8px" }}>
            {Array.from(
              new Set([...(session.unrecognised_roles ?? []), ...Object.keys(roleOverrides)])
            ).map((rawRole) => (
              <div
                key={rawRole}
                style={{ display: "grid", gridTemplateColumns: "1fr 1.2fr", gap: "10px", alignItems: "center" }}
              >
                <span className="mono" style={{ fontSize: "12.5px" }}>
                  Dataset role: <strong>{rawRole}</strong>
                </span>
                <select
                  className="fm-select"
                  aria-label={`Map role ${rawRole}`}
                  value={roleOverrides[rawRole] ?? ""}
                  onChange={(e) =>
                    setRoleOverrides((prev) => ({
                      ...prev,
                      [rawRole]: e.target.value || null,
                    }))
                  }
                >
                  <option value="">Leave unmapped / keep raw</option>
                  {(isSupportedGameId(confirmedGame) ? GAME_REGISTRY[confirmedGame].roles : []).map(
                    (officialRole) => (
                      <option key={officialRole} value={officialRole}>
                        {officialRole}
                      </option>
                    )
                  )}
                </select>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Explicit Cleaning Options */}
      <div className="fm-panel" style={{ padding: "16px", display: "flex", flexWrap: "wrap", gap: "20px", alignItems: "center" }}>
        <div className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
          CLEANING ACTIONS (PREVIEWED &amp; OPT-IN):
        </div>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={dropDuplicates}
            onChange={(e) => setDropDuplicates(e.target.checked)}
          />
          Remove exact duplicate rows ({session.duplicate_row_count} found)
        </label>
        <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "13px", cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={coerceNegatives}
            onChange={(e) => setCoerceNegatives(e.target.checked)}
          />
          Convert negative values in non-negative metrics to missing (NaN)
        </label>
      </div>

      {/* Column Mapping Table + Search Filter */}
      <div className="fm-panel" style={{ padding: "16px", display: "grid", gap: "12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flex: "1 1 240px", maxWidth: "360px" }}>
            <Search size={14} color="var(--text-muted)" />
            <input
              type="search"
              className="fm-input"
              placeholder="Filter source columns..."
              value={colFilter}
              onChange={(e) => setColFilter(e.target.value)}
            />
          </div>
          <label style={{ display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "12.5px", cursor: "pointer" }}>
            <input
              type="checkbox"
              checked={onlyUnmappedOrLow}
              onChange={(e) => setOnlyUnmappedOrLow(e.target.checked)}
            />
            Show only unmapped or low/medium confidence ({filteredSuggestions.length} shown)
          </label>
        </div>

        <div style={{ overflowX: "auto" }}>
          <table className="fm-table">
            <thead>
              <tr>
                <th>Source Column</th>
                <th>Type</th>
                <th>Sample Values</th>
                <th>Confidence</th>
                <th>Mapped Canonical Field</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {filteredSuggestions.map((s) => {
                const current = mappings[s.source_column] ?? "";
                const badgeColor =
                  s.confidence === "High"
                    ? "var(--status-good)"
                    : s.confidence === "Medium"
                      ? "var(--status-warn)"
                      : "var(--text-muted)";
                return (
                  <tr key={s.source_column}>
                    <td className="mono" style={{ fontWeight: 600 }}>{s.source_column}</td>
                    <td className="mono" style={{ color: "var(--user-accent)" }}>{s.inferred_type}</td>
                    <td style={{ color: "var(--text-secondary)" }}>
                      {s.sample_values.slice(0, 3).join(", ") || "—"}
                    </td>
                    <td className="mono" style={{ color: badgeColor }}>
                      {s.confidence} ({Math.round(s.score * 100)}%)
                    </td>
                    <td style={{ minWidth: "210px" }}>
                      <select
                        className="fm-select"
                        aria-label={`Map ${s.source_column}`}
                        value={current}
                        onChange={(e) =>
                          setMappings((prev) => ({
                            ...prev,
                            [s.source_column]: e.target.value || null,
                          }))
                        }
                      >
                        <option value="">Ignore / Not Used</option>
                        {canonicalFields.map((cf) => (
                          <option key={cf.name} value={cf.name}>
                            {cf.name} ({cf.domain})
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style={{ color: "var(--text-secondary)", fontSize: "12px" }}>
                      {s.reason}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {session.cleaning_summary && (
        <div className="fm-panel" style={{ padding: "14px 16px", borderColor: "var(--status-good)", display: "flex", gap: "10px", alignItems: "center", fontSize: "13px" }}>
          <CheckCircle2 size={16} color="var(--status-good)" />
          <span>
            Last cleaning run: {session.cleaning_summary.original_rows} original →{" "}
            {session.cleaning_summary.retained_rows} retained ({session.cleaning_summary.changed_values} values adjusted).
          </span>
        </div>
      )}
    </div>
  );
}
