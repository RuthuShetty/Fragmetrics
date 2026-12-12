# ☆ FRAGMETRICS
### Every Frag Counts. Every Stat Matters.

**FRAGMETRICS** is a VALORANT-focused Competitive Gaming Analytics and Data Engineering platform designed to transform raw match data into meaningful performance insights.

It combines data ingestion, ETL processing, statistical analysis, interactive visualisation, and persistent storage into one platform.

<img width="1870" height="392" alt="image" src="https://github.com/user-attachments/assets/d64cbaf9-8a1d-414a-892c-36ac7e54cbb9"/>

---

## ☆ Core Features

### 1. Personal Analytics
- Upload match datasets in CSV and XLSX formats.
- Analyse K/D ratio, KDA, win rate, and other available performance metrics.
- Explore agent and map performance.
- Review match history and individual performance trends.
- Generate insights from uploaded datasets.

### 2. Data Engineering Pipeline
- Data extraction and ingestion.
- Dataset profiling and validation.
- Data cleaning and transformation.
- Data standardisation and processing.
- Pipeline monitoring and reporting.
- Export processed datasets.

### 3. Performance Intelligence
- Track performance progression over time.
- Analyse consistency and performance fluctuations.
- Identify statistical outliers and correlations.
- Explore agent-specific performance.
- Generate data-driven performance reports.

### 4. VCT Explorer
Explore the competitive VALORANT ecosystem through:
- Americas
- EMEA
- Pacific
- China

Includes regional exploration, team information, and verified championship records.

### 5. Account & Security
- Account registration and authentication.
- Email verification through SMTP.
- Persistent authentication sessions.
- Secure HTTP-only session and refresh-token cookies.
- Two-factor authentication (2FA).
- Recovery codes and session management.
- Password management.

### 6. Settings & Preferences
- Account and security management.
- Analytics preferences.
- Data management.
- Notification preferences.
- About and support information.

---

## ☆ Technology Stack

| Category | Technologies |
|---|---|
| Frontend | React, TypeScript, Vite |
| Visualisation | ECharts |
| UI & Animation | Framer Motion |
| Backend | Python, FastAPI |
| Data Processing | Pandas, NumPy |
| Statistical Analysis | SciPy, Statsmodels |
| File Processing | OpenPyXL |
| HTTP Integration | HTTPX |
| Database | PostgreSQL (Neon) |
| Authentication | Secure session and refresh-token cookies, TOTP |
| Email Services | Gmail SMTP |
| Hosting | Vercel |
| Testing | Pytest, Vitest, Playwright |

---

## ☆ Architecture

FRAGMETRICS uses a separated frontend and backend architecture.

```text
                 USER
                  |
                  v
       React + TypeScript Frontend
          (Vercel Deployment)
                  |
                  v
          FastAPI REST API
          (Vercel Deployment)
                  |
          +-------+-------+
          |       |       |
          v       v       v
       Neon    Pandas   Gmail SMTP
     PostgreSQL   ETL    Verification
          |
          v
    Persistent Storage
```

### ☆ Production Deployment

| Component | Platform | URL |
|---|---|---|
| Frontend | Vercel | https://fragmetrics.vercel.app |
| Backend | Vercel | https://fragmetrics-api.vercel.app |
| Database | Neon PostgreSQL | Managed database |

---

## ☆ Local Installation

### Prerequisites
- Python 3.11+
- Node.js 20+
- npm
- PostgreSQL database (optional for local development, required for persistent production storage)

### 1. Clone the repository

```bash
git clone https://github.com/RuthuShetty/Fragmetrics.git
cd Fragmetrics
```

### 2. Backend Setup

```bash
cd backend
pip install -r requirements.txt
```

Configure the backend environment variables in `backend/.env`.

```env
DATABASE_URL=your_postgresql_connection_string
AUTH_SECRET_KEY=your_secure_secret
APP_ENV=development

SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your_email
SMTP_PASSWORD=your_app_password
SMTP_FROM_EMAIL=FRAGMETRICS <your_email>
SMTP_USE_TLS=true
SMTP_USE_SSL=false
```

Never commit `.env` files or expose credentials.

Start the backend:

```bash
uvicorn app.main:app --reload
```

### 3. Frontend Setup

Open a separate terminal:

```bash
cd frontend
npm install
npm run dev
```

The frontend will be available at the local Vite development address displayed in your terminal.

---

## ☆ Environment Configuration

Production environment variables are configured through the Vercel project settings.

**Backend configuration:**
- `DATABASE_URL`
- `AUTH_SECRET_KEY`
- `APP_ENV`
- SMTP configuration variables

The frontend and backend communicate through the production API routing configuration.

---

## ☆ Testing

The project includes automated testing across its backend and frontend.

**Backend:** Pytest  
**Frontend:** Vitest  
**End-to-end:** Playwright

Run backend tests:

```bash
cd backend
pytest
```

Run frontend tests:

```bash
cd frontend
npm run test
```

Build the frontend:

```bash
npm run build
```

---

## ☆ Data & API Limitations

- Personal analytics depend on the datasets uploaded by users.
- Metrics are calculated from the available columns and records.
- Professional esports statistics and personal match statistics are treated as separate data sources.
- Official Riot Games VALORANT API access is subject to Riot's approval and access restrictions.
- Championship and tournament records should be based on verified information.
- PostgreSQL provides persistent production storage.

---

## ☆ Disclaimer

FRAGMETRICS is an independent, educational and portfolio project. It is not affiliated with, endorsed by, or sponsored by Riot Games.

VALORANT and all associated trademarks belong to their respective owners.

