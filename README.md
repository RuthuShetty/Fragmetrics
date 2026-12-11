# FRAGMETRICS

**Every Frag Counts. Every Stat Matters.**

FRAGMETRICS is a full-stack Competitive Gaming Analytics & Esports Intelligence Platform built with **React + TypeScript + Vite + ECharts + Framer Motion** on the frontend and **Python + FastAPI + Pandas + NumPy + SciPy + Statsmodels + OpenPyXL + HTTPX** on the backend.

> **Independent Project Disclaimer:** FRAGMETRICS is an independent portfolio & analytics platform. It is not affiliated with, endorsed by, or an official product of Riot Games or Blizzard Entertainment.

---

## Core Capabilities

### 1. Final 3-Game Architecture, Game Data Isolation & Black-First Visual System
- **Strict 3-Game Scope:** `VALORANT` (`VCT`), `League of Legends` (`LoL Esports`), and `Overwatch` (`OWCS`).
- **Integrated Game Logos:** Uses the supplied game logo assets in [`frontend/src/assets/logos/`](frontend/src/assets/logos) consistently across the Landing Page, navigation switcher, headers, upload guidance, and profile cards.
- **Strict Game Data Isolation:** Every uploaded dataset, filter selection, API query (`AbortController` + request sequence guard), analytics summary, and character telemetry panel is strictly isolated per `game_id`. Switching games immediately refreshes the dashboard and never leaks another game's data.
- **Zero Preloaded Synthetic Samples:** Every game starts cleanly with an informative empty state until you upload your own `.csv` / `.xlsx` dataset or browse verified tournament records. Blank CSV templates are available in `sample_data/`.
- **Black-First Design + Complementary Hover System:** Near-black obsidian surfaces (`#0A0B0E` / `#111317` / `#171A20`), game-specific subtle accents (`VALORANT` Crimson + Teal hover, `League of Legends` Royal Blue/Gold + Amber hover, `Overwatch` Tactical Orange + Cyan hover), distinct hover/selected/disabled/loading control states, **6 user accent palettes**, and **Dark / Light / System** surface modes.
- **Strict Game-Specific Role System:**
  - **VALORANT:** `Duelist`, `Controller`, `Sentinel`, `Initiator`
  - **League of Legends:** `Top`, `Jungle`, `Mid`, `Bot / ADC`, `Support`
  - **Overwatch:** `Tank`, `Damage`, `Support`

### 2. Workflow A — Upload & Analyse (Local-First)
- Upload `.csv` (UTF-8, UTF-8-SIG, CP1252, Latin-1) or `.xlsx` (multi-sheet selection, `read_only=True`, `data_only=True` — macros/formulas are never executed) up to 100 MB (configurable).
- Four-stage interactive workflow (`Upload File` → `Profile & Detect` → `Schema & Roles` → `Visualise & Export`) with column completeness bars, duplicate/negative value opt-in cleaning previews, and unrecognised role manual mapping.
- **Sticky Right-Side Character Analytics Panel:** Computes top-played Agent / Champion / Hero, selection counts, percentage of matches, win rates, and hours played (**calculated strictly when valid duration data is present**, never fabricated).
- Validated metric registry (`K/D`, `KDA`, `Win Rate`, `Headshot Rate` with explicit denominator confirmation, `Avg Damage`, `CS/min`, `Gold/min`, etc.), ECharts interactive visualisations, SciPy statistical summaries, and multi-format exports (`CSV`, multi-sheet `XLSX`, `Mapping JSON`, `Summary Markdown`).

### 3. Workflow B — Multi-Game Esports Discovery & Comparison Centre
- **Explore Professional Players & Championships:** Filterable verified tournament directory (`VCT`, `LoL Esports`, `OWCS`), game-specific **Region** & **Year (`2024–2026`)** dropdowns, dedicated **Championship Winner History** ledger (distinguishing `Regional`, `International`, and `World Championship` winners), and live identifier lookup (`Riot ID + Tagline + Region`, `BattleTag`).
- **Comparison Centre (`/app/compare`):**
  - **Player vs Player:** Symmetrical side-by-side layout (left portrait/name with stats right; right stats left of portrait/name), title comparisons, and verified milestones across **VCT**, **LoL Esports**, and **OWCS**.
  - **Team vs Team:** Official team logos, documented rosters, championship title breakdown charts, and documented finals head-to-head series without arbitrary composite winner weights.

---

## Installation & Startup

### Prerequisites
- **Python** 3.11+
- **Node.js** 20+ and **npm**

### 1. Backend Setup
```powershell
cd backend
python -m pip install -r requirements.txt
copy .env.example .env   # Optional: set RIOT_API_KEY for LoL live lookups
python -m uvicorn app.main:app --reload --port 8000
```

### 2. Frontend Setup
```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173` in your browser. Vite proxies `/api/*` requests to `http://127.0.0.1:8000`.

---

## Running Tests

### Backend (`pytest`)
```powershell
cd backend
python -m pytest -v
```

### Frontend Unit Tests (`vitest`) & Production Build
```powershell
cd frontend
npm test
npm run build
```

### End-to-End Cross-Feature Browser Tests (`playwright`)
Ensure backend & frontend servers are running (or let Playwright `webServer` start them), then run:
```powershell
cd frontend
npx playwright test --reporter=list
```

---

## Known Limitations & API Feasibility
- **VALORANT (`val-match-v1`):** Official Riot match endpoints return `403 Forbidden` without an approved Production Key and explicit Riot Sign-On (RSO) user consent. Verified VCT tournament records, Liquipedia references, and manual CSV/XLSX uploads are supported cleanly.
- **League of Legends:** Official Riot API (`account-v1`, `match-v5`) works when `RIOT_API_KEY` is configured in `backend/.env` (Development keys expire every 24h; rate limits: 20 req/1s, 100 req/2m).
- **Overwatch:** Queried via the open-source OverFast API (`overfast-api.tekrop.fr`), subject to Blizzard career profile privacy settings and upstream throttling.
- **Verified Esports Telemetry Scope:** Championship winner history (`2024–2026`) and pro player/team records in `esports_registry.py` store only verified tournament results and Liquipedia references. Unverified per-match pro K/D or ACS arrays are never fabricated; users needing match-level statistical telemetry can upload local `.csv`/`.xlsx` datasets.
