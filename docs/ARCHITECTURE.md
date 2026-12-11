# FRAGMETRICS Architecture

## High-Level Design

FRAGMETRICS separates presentation (`frontend/`) from ingestion, statistical computation, character/esports registries, and external provider integrations (`backend/`):

```text
React + TS + Vite + ECharts (localhost:5173)
        │  REST / JSON / Multipart Upload (/api/*)
        ▼
FastAPI Backend (localhost:8000)
  ├── api/          REST endpoints (health, games, datasets, analytics, players, esports)
  ├── core/         Canonical schema, 3 game profiles, strict roles, TTL cache, DatasetStore
  ├── services/
  │    ├── ingestion/   CSV/XLSX reader, column profiler, 3-game & granularity detector
  │    ├── mapping/     Alias dictionary, conservative fuzzy mapper, conflict & role validator
  │    ├── processing/  Validation rules & non-destructive cleaning/standardisation
  │    ├── metrics/     Modular metric registry (Available / Unavailable / Needs Confirmation)
  │    ├── analytics/   Aggregations, CharacterAnalytics, SciPy statistical tests, insights
  │    ├── exports/     CSV, multi-sheet XLSX, mapping JSON, Markdown summary
  │    └── providers/   Riot LoL, Riot VAL (honest status), OverFast OW2, Liquipedia MediaWiki
  └── data/         Character portrait registries & verified VCT / LoL Esports / OWCS records
```

## Game Data Isolation & Stale-Response Protection
- **Frontend (`DatasetContext.tsx`):** Stores uploaded session + computed analytics in `slots: Record<GameId, GameDatasetSlot>` (`valorant`, `lol`, `overwatch`), issues per-request `AbortController` signals, and checks synchronous `activeGameRef` + monotonic request sequence numbers before committing any response.
- **Backend (`routes_analytics.py` & `routes_datasets.py`):** Validates `game_id` against the session's `confirmed_game` on analytics queries, rejecting cross-game queries with HTTP `409 Conflict`.

## PostgreSQL Readiness
`backend/app/core/store.py` encapsulates dataset persistence behind `DatasetStore` (`create`, `get`, `delete`), and `canonical_schema.py` defines typed domains (`Match`, `Player`, `Combat`, `Shooting`, `Game Entities`, `Outcomes`, `Events`). Replacing in-memory `DatasetStore` with SQLAlchemy + PostgreSQL requires no changes to ingestion, mapping, or analytics service logic.
