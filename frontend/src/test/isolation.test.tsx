import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ThemeProvider } from "../theme/ThemeProvider";
import { DatasetProvider, useDataset } from "../state/DatasetContext";
import type { GameId } from "../config/games";
import type { DatasetSessionState } from "../types/dataset";

const mockSession = (name: string): DatasetSessionState => ({
  dataset_id: "ds_valorant",
  game_id: "valorant",
  source: "user_upload",
  session_id: "sess_valorant",
  schema_version: "1.0",
  processing_status: "standardised",
  filename: name,
  file_size_bytes: 512,
  sheet_names: [],
  selected_sheet: null,
  row_count: 10,
  column_count: 5,
  duplicate_row_count: 0,
  detected_game: "valorant",
  game_confidence: 0.95,
  confirmed_game: "valorant",
  detected_grain: "player_match",
  grain_confidence: 0.9,
  grain_warnings: [],
  confirmed_grain: "player_match",
  preview_rows: [],
  columns: [],
  mapping_suggestions: [],
  confirmed_mappings: {},
  validation_errors: [],
  validation_warnings: [],
  cleaning_applied: true,
  standardised: true,
});

function StateProbe() {
  const { session, setSession, filters, setFilters, createRequestSignal, isCurrentRequest, resetAll } =
    useDataset();
  const [req, setReq] = useState<{ gameAtStart: GameId; seq: number } | null>(null);
  const [, setTick] = useState(0);

  return (
    <div>
      <span data-testid="active-file">{session?.filename ?? "NONE"}</span>
      <span data-testid="active-filter">{filters.map?.[0] ?? "NONE"}</span>
      <span data-testid="req-valid">
        {req ? String(isCurrentRequest(req.gameAtStart, req.seq)) : "UNSET"}
      </span>
      <button onClick={() => setSession(mockSession("val.csv"), "valorant")}>load-val</button>
      <button onClick={() => setFilters({ map: ["Ascent"] })}>set-filter</button>
      <button onClick={() => setReq(createRequestSignal())}>start-req</button>
      <button
        onClick={() => {
          createRequestSignal();
          setTick((t) => t + 1);
        }}
      >
        supersede-req
      </button>
      <button onClick={() => resetAll("valorant")}>reset-val</button>
    </div>
  );
}

describe("VALORANT Dataset Context & Stale Request Guard", () => {
  it("tracks session filters cleanly and invalidates superseded requests", () => {
    render(
      <ThemeProvider>
        <DatasetProvider>
          <StateProbe />
        </DatasetProvider>
      </ThemeProvider>
    );

    fireEvent.click(screen.getByText("load-val"));
    fireEvent.click(screen.getByText("set-filter"));
    expect(screen.getByTestId("active-file")).toHaveTextContent("val.csv");
    expect(screen.getByTestId("active-filter")).toHaveTextContent("Ascent");

    fireEvent.click(screen.getByText("start-req"));
    expect(screen.getByTestId("req-valid")).toHaveTextContent("true");

    fireEvent.click(screen.getByText("supersede-req"));
    expect(screen.getByTestId("req-valid")).toHaveTextContent("false");

    fireEvent.click(screen.getByText("reset-val"));
    expect(screen.getByTestId("active-file")).toHaveTextContent("NONE");
    expect(screen.getByTestId("active-filter")).toHaveTextContent("NONE");
  });
});
