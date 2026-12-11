# ☆ FRAGMETRICS

**Every Frag Counts. Every Stat Matters.**

FRAGMETRICS is a VALORANT-focused performance analytics and data engineering platform that transforms raw gaming data into meaningful statistical insights.

Built using **React, TypeScript, Vite, ECharts, Python, FastAPI, Pandas and NumPy**, it combines personal match analytics, ETL data processing, performance intelligence and professional VCT esports exploration.

<img width="1897" height="382" alt="Screenshot 2026-12-11 181026" src="https://github.com/user-attachments/assets/61c35a12-654c-4a3b-8f2d-ce122f413454" />
 

## ☆ Project Objective

FRAGMETRICS combines data engineering, statistical analysis and competitive gaming to demonstrate how raw gaming data can be transformed into structured information, actionable insights and meaningful performance reports.

> **Disclaimer:** FRAGMETRICS is an independent project and is not affiliated with or endorsed by Riot Games.

## ☆ Features

### Personal Analytics
- Upload and analyse CSV and Excel match datasets.
- Calculate K/D, KDA, win rate and other supported metrics.
- Explore agent and map performance.
- Track match history and performance trends.
- Generate statistical visualisations and reports.

### Data Engineering Pipeline
- Extract, profile, validate and clean raw datasets.
- Transform and standardise gaming data.
- Detect missing values, duplicates and inconsistencies.
- Monitor ETL execution and data quality.
- Export processed datasets in CSV and Excel formats.

### Performance Intelligence
- Analyse performance progression and consistency.
- Identify statistical outliers and correlations.
- Discover best-performing agents and maps.
- Generate data-driven performance insights.
- Create downloadable performance reports.

### VCT Esports Explorer
- Explore VCT Americas, EMEA, Pacific and China.
- Browse professional teams and regional competitions.
- View verified championship history and tournament results.

## ☆ Tech Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Visualisation | ECharts |
| Backend | Python, FastAPI |
| Data Processing | Pandas, NumPy |
| Statistics | SciPy, Statsmodels |
| Database | PostgreSQL |
| Authentication | Email, SMTP |
| Testing | Pytest, Vitest, Playwright |

## ☆ Installation

**Prerequisites:** Python 3.11+, Node.js 20+, npm.

### Backend

```powershell
cd backend
python -m pip install -r requirements.txt
copy .env.example .env
python -m uvicorn app.main:app --reload --port 8000
```

### Frontend

```powershell
cd frontend
npm install
npm run dev
```

Open `http://127.0.0.1:5173`.

## Running Tests

```powershell
cd backend
python -m pytest -v
```

```powershell
cd frontend
npm test
npm run build
```

## ☆  Data & API Limitations

- VALORANT personal match data requires authorised access through Riot's approved API processes or user-provided datasets.
- Professional esports records are distinguished from personal match statistics.
- Metrics are calculated only when the required source data is available.
- PostgreSQL persistence requires a configured `DATABASE_URL`; otherwise, processing may remain session-based.

