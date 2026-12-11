# FRAGMETRICS Game Configuration, Roles & Character Registry

## 1. Central 3-Game Registry

| Game ID | Name | Circuit | Esports Regions | Roles (Strict) | Entity |
| --- | --- | --- | --- | --- | --- |
| `valorant` | VALORANT | VCT | Americas, EMEA, Pacific, China | Duelist, Controller, Sentinel, Initiator | Agent (`valorant-api.com`) |
| `lol` | League of Legends | LoL Esports | Americas (LCS / CBLOL), EMEA (LEC), Korea (LCK), China (LPL), Asia-Pacific (LCP) | Top, Jungle, Mid, Bot / ADC, Support | Champion (Riot Data Dragon `16.24.1`) |
| `overwatch` | Overwatch | OWCS | North America, EMEA, Asia (Korea / Japan / Pacific), China | Tank, Damage, Support | Hero (`overfast-api.tekrop.fr`) |

Single sources of truth live in:
- **Frontend:** `frontend/src/config/games.ts`
- **Backend:** `backend/app/core/game_profiles.py` & `backend/app/core/roles.py`

## 2. Supplied Logo Assets

Logos are stored directly in `frontend/src/assets/logos/` and rendered via `<GameLogo />` (`frontend/src/components/GameEmblem.tsx`) preserving original aspect ratios (`object-fit: contain`):
- `valorant-logo.png`
- `lol-logo.jpg`
- `overwatch-logo.png`

## 3. Verified Character Asset Registry (`backend/app/data/characters.json`)

Generated and verified via `backend/app/data/build_character_registry.py`:
- **VALORANT:** 30 playable Agents (`valorant-api.com/v1/agents?isPlayableCharacter=true`)
- **League of Legends:** 173 Champions (Riot Data Dragon patch `16.24.1`)
- **Overwatch:** 55 Heroes (`overfast-api.tekrop.fr/heroes`)

Exposed at `GET /api/games/{game_id}/characters` and joined onto uploaded dataset aggregations inside `backend/app/services/analytics/character_analytics.py`.

## 4. Esports Comparison & Championship History Registry (`backend/app/data/esports_registry.py`)

Exposed via `GET /api/esports/{game_id}/catalog`, `POST /api/esports/{game_id}/compare/players`, and `POST /api/esports/{game_id}/compare/teams`:
- Covers **VCT**, **LoL Esports**, and **OWCS** teams, verified rosters, players, documented finals head-to-head results, and **2024–2026** regional/international/world championship winners.
- Player portraits and team logos use verified Liquipedia Commons URLs with graceful `<SafeMedia />` monogram fallbacks when unverified or unreachable.
