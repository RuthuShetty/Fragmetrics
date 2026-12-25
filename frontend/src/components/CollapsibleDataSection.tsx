import { useMemo, useState, type ReactNode } from "react";
import { ArrowDownAZ, ArrowUpZA, ChevronDown, ChevronUp, Search } from "lucide-react";

export function CollapsibleSection({
  title,
  count,
  countLabel,
  summary,
  defaultOpen = false,
  badgeColor,
  rightExtra,
  testId,
  children,
}: {
  title: string;
  count?: number;
  countLabel?: string;
  summary?: ReactNode;
  defaultOpen?: boolean;
  badgeColor?: string;
  rightExtra?: ReactNode;
  testId?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section
      className="fm-panel fm-collapsible-card"
      data-testid={testId}
      style={{ padding: "14px 16px", display: "grid", gap: "10px" }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: "10px",
        }}
      >
        <div style={{ display: "grid", gap: "4px", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span
              className="mono"
              style={{
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.06em",
                color: badgeColor ?? "var(--game-primary)",
              }}
            >
              {title}
              {count !== undefined ? ` (${count.toLocaleString()})` : ""}
            </span>
            {countLabel && (
              <span className="fm-tag" style={{ fontSize: "10px" }}>
                {countLabel}
              </span>
            )}
          </div>
          {!open && summary && (
            <div style={{ fontSize: "12.5px", color: "var(--text-secondary)", lineHeight: 1.45 }}>
              {summary}
            </div>
          )}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
          {rightExtra}
          <button
            type="button"
            className="fm-btn"
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            style={{ fontSize: "11px", padding: "5px 11px", whiteSpace: "nowrap" }}
          >
            {open ? (
              <>
                COLLAPSE <ChevronUp size={13} />
              </>
            ) : (
              <>
                VIEW ALL RECORDS <ChevronDown size={13} />
              </>
            )}
          </button>
        </div>
      </div>

      <div className={`fm-collapse-body ${open ? "is-open" : ""}`} aria-hidden={!open}>
        <div className="fm-collapse-inner">{open && children}</div>
      </div>
    </section>
  );
}

export function CollapsibleDataTable({
  title,
  rows,
  columns,
  summary,
  countLabel,
  totalCount,
  defaultOpen = false,
  pageSizeDefault = 25,
  maxBodyHeight = 460,
  rightExtra,
  badgeColor,
  testId,
  onRowClick,
}: {
  title: string;
  rows: Array<Record<string, unknown>>;
  columns?: Array<{ key: string; label: string; numeric?: boolean }>;
  summary?: ReactNode;
  countLabel?: string;
  totalCount?: number;
  defaultOpen?: boolean;
  pageSizeDefault?: number;
  maxBodyHeight?: number;
  rightExtra?: ReactNode;
  badgeColor?: string;
  testId?: string;
  onRowClick?: (row: Record<string, unknown>) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sortCol, setSortCol] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [pageSize, setPageSize] = useState(pageSizeDefault);
  const [page, setPage] = useState(0);

  const resolvedCols = useMemo(() => {
    if (columns && columns.length > 0) return columns;
    if (rows.length === 0) return [];
    return Object.keys(rows[0]).map((k) => ({ key: k, label: k }));
  }, [columns, rows]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((row) =>
      resolvedCols.some((c) => {
        const val = row[c.key];
        return val !== null && val !== undefined && String(val).toLowerCase().includes(q);
      })
    );
  }, [rows, resolvedCols, searchQuery]);

  const sorted = useMemo(() => {
    if (!sortCol) return filtered;
    return [...filtered].sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      const na = Number(va);
      const nb = Number(vb);
      let cmp = 0;
      if (!Number.isNaN(na) && !Number.isNaN(nb) && String(va).trim() !== "" && String(vb).trim() !== "") {
        cmp = na - nb;
      } else {
        cmp = String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: "base" });
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
  }, [filtered, sortCol, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages - 1);
  const visibleRows = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const toggleSort = (colKey: string) => {
    if (sortCol === colKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortCol(colKey);
      setSortDir("desc");
    }
    setPage(0);
  };

  return (
    <CollapsibleSection
      title={title}
      count={totalCount ?? rows.length}
      countLabel={countLabel}
      summary={summary}
      defaultOpen={defaultOpen}
      badgeColor={badgeColor}
      rightExtra={rightExtra}
      testId={testId}
    >
      <div style={{ display: "grid", gap: "10px", paddingTop: "4px" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "8px",
          }}
        >
          <div style={{ position: "relative", minWidth: "210px", flex: "1 1 240px", maxWidth: "360px" }}>
            <Search
              size={13}
              color="var(--text-muted)"
              style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", pointerEvents: "none" }}
            />
            <input
              type="search"
              className="fm-input"
              placeholder={`Search ${rows.length} record(s)...`}
              aria-label={`Search ${title}`}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setPage(0);
              }}
              style={{ paddingLeft: "30px", fontSize: "12px", paddingTop: "6px", paddingBottom: "6px" }}
            />
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
              {sorted.length === 0
                ? "0 matching records"
                : `Showing ${safePage * pageSize + 1}–${Math.min(sorted.length, (safePage + 1) * pageSize)} of ${sorted.length}`}
            </span>
            <select
              className="fm-select"
              aria-label="Rows per page"
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(0);
              }}
              style={{ width: "auto", fontSize: "11.5px", padding: "4px 8px" }}
            >
              <option value={25}>25 / page</option>
              <option value={50}>50 / page</option>
              <option value={100}>100 / page</option>
              <option value={250}>250 / page</option>
            </select>
          </div>
        </div>

        <div
          style={{
            maxHeight: `${maxBodyHeight}px`,
            overflowY: "auto",
            overflowX: "auto",
            border: "1px solid var(--border-subtle)",
            borderRadius: "var(--radius-sm)",
          }}
        >
          <table className="fm-table" style={{ margin: 0 }}>
            <thead style={{ position: "sticky", top: 0, background: "var(--bg-surface)", zIndex: 2 }}>
              <tr>
                {resolvedCols.map((col) => {
                  const active = sortCol === col.key;
                  return (
                    <th key={col.key}>
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        style={{
                          background: "none",
                          border: "none",
                          padding: 0,
                          color: active ? "var(--game-primary)" : "inherit",
                          font: "inherit",
                          textTransform: "inherit",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: "4px",
                          cursor: "pointer",
                        }}
                      >
                        <span>{col.label}</span>
                        {active && (sortDir === "asc" ? <ArrowUpZA size={12} /> : <ArrowDownAZ size={12} />)}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={Math.max(1, resolvedCols.length)} style={{ textAlign: "center", color: "var(--text-muted)", padding: "18px" }}>
                    No records match your current filter.
                  </td>
                </tr>
              ) : (
                visibleRows.map((row, rIdx) => (
                  <tr
                    key={rIdx}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    style={onRowClick ? { cursor: "pointer" } : undefined}
                    title={onRowClick ? "Click row to inspect full match telemetry" : undefined}
                  >
                    {resolvedCols.map((c) => {
                      const val = row[c.key];
                      return (
                        <td key={c.key} className="mono">
                          {val === null || val === undefined || val === "" ? "—" : String(val)}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {totalPages > 1 && (
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            <span className="mono" style={{ fontSize: "11px", color: "var(--text-muted)" }}>
              Page {safePage + 1} of {totalPages}
            </span>
            <div style={{ display: "flex", gap: "6px" }}>
              <button
                type="button"
                className="fm-btn"
                disabled={safePage === 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                style={{ padding: "4px 10px", fontSize: "11px" }}
              >
                Previous
              </button>
              <button
                type="button"
                className="fm-btn"
                disabled={safePage >= totalPages - 1}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                style={{ padding: "4px 10px", fontSize: "11px" }}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </CollapsibleSection>
  );
}
