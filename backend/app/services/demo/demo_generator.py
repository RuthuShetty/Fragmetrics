"""Deterministic synthetic VALORANT match dataset generator for interactive Demo Mode.

Generates 72 varied, fictional player-match observations across verified VALORANT maps
and agents for fictional handle ``KuroDemo#DEMO``. Never writes to user accounts or
presents synthetic matches as official Riot Games / professional VCT data.
"""

from __future__ import annotations

import csv
import io
import random
from datetime import date, timedelta
from typing import Dict, List, Tuple

DEMO_FILENAME = "fragmetrics_demo_valorant.csv"
DEMO_PLAYER_NAME = "KuroDemo#DEMO"
DEMO_SEED = 20261225
DEMO_MATCH_COUNT = 72

# (Agent Name, Role, Base Kills, Base Deaths, Base Assists, Base FK, Weight)
_AGENT_PROFILES: List[Tuple[str, str, float, float, float, float, float]] = [
    ("Clove", "Controller", 18.8, 13.6, 8.2, 2.3, 0.22),
    ("Jett", "Duelist", 20.4, 14.8, 4.4, 3.6, 0.19),
    ("Omen", "Controller", 16.5, 13.4, 8.8, 1.8, 0.14),
    ("Reyna", "Duelist", 19.9, 15.0, 4.1, 3.2, 0.11),
    ("Sova", "Initiator", 15.8, 12.9, 9.6, 1.5, 0.11),
    ("Fade", "Initiator", 16.2, 13.3, 9.1, 1.7, 0.09),
    ("Killjoy", "Sentinel", 16.9, 12.2, 5.2, 1.9, 0.08),
    ("Cypher", "Sentinel", 16.1, 12.4, 5.6, 1.6, 0.06),
]

# (Map Name, Win Probability, Kills Mod, Weight)
_MAP_PROFILES: List[Tuple[str, float, float, float]] = [
    ("Ascent", 0.68, +1.5, 0.17),
    ("Bind", 0.62, +1.0, 0.15),
    ("Haven", 0.56, +0.4, 0.14),
    ("Lotus", 0.54, +0.2, 0.13),
    ("Sunset", 0.52, +0.0, 0.12),
    ("Split", 0.48, -0.5, 0.11),
    ("Icebox", 0.44, -0.9, 0.10),
    ("Abyss", 0.39, -1.2, 0.08),
]


def build_demo_valorant_csv() -> bytes:
    """Return UTF-8 CSV bytes containing 72 deterministic fictional VALORANT matches."""
    rng = random.Random(DEMO_SEED)

    agents = [a[0] for a in _AGENT_PROFILES]
    agent_weights = [a[6] for a in _AGENT_PROFILES]
    agent_lookup: Dict[str, Tuple[str, str, float, float, float, float, float]] = {
        a[0]: a for a in _AGENT_PROFILES
    }

    maps = [m[0] for m in _MAP_PROFILES]
    map_weights = [m[3] for m in _MAP_PROFILES]
    map_lookup: Dict[str, Tuple[str, float, float, float]] = {m[0]: m for m in _MAP_PROFILES}

    start_date = date(2026, 10, 24)
    current_date = start_date

    # Intentional pop-off & cold match indices for authentic statistical outlier & distribution coverage
    outlier_popoff_indices = {18, 53}
    outlier_cold_indices = {37}

    rows: List[Dict[str, object]] = []
    for idx in range(DEMO_MATCH_COUNT):
        if idx > 0 and idx % rng.choice([1, 2, 2]) == 0:
            current_date = current_date + timedelta(days=rng.choice([1, 1, 2]))

        agent_name = rng.choices(agents, weights=agent_weights, k=1)[0]
        _, _, base_k, base_d, base_a, base_fk, _ = agent_lookup[agent_name]

        map_name = rng.choices(maps, weights=map_weights, k=1)[0]
        _, map_wr, map_k_mod, _ = map_lookup[map_name]

        # Subtle gradual skill progression across the 2-month window
        form_drift = (idx / DEMO_MATCH_COUNT) * 1.4

        if idx in outlier_popoff_indices:
            won = True
        elif idx in outlier_cold_indices:
            won = False
        else:
            won = rng.random() < min(0.82, max(0.24, map_wr + (form_drift * 0.03)))

        is_overtime = rng.random() < 0.14
        if is_overtime:
            winner_rounds = rng.choice([14, 15])
            loser_rounds = winner_rounds - 2
        else:
            winner_rounds = 13
            loser_rounds = rng.randint(4, 11)

        rounds_won = winner_rounds if won else loser_rounds
        rounds_lost = loser_rounds if won else winner_rounds
        rounds_played = rounds_won + rounds_lost
        round_scale = rounds_played / 21.0

        # Outcome adjustment (wins tend stronger while preserving realistic carry losses & quiet wins)
        win_k_shift = 2.4 if won else -1.8
        win_d_shift = -1.7 if won else 2.2
        if not won and rng.random() < 0.16:
            win_k_shift = 3.1  # Tough team-diff loss with high individual frags

        kills = max(
            6,
            int(round((base_k + map_k_mod + form_drift + win_k_shift + rng.gauss(0, 3.1)) * round_scale)),
        )
        deaths = max(
            6,
            int(round((base_d + win_d_shift + rng.gauss(0, 2.6)) * round_scale)),
        )
        assists = max(
            1,
            int(round((base_a + (1.1 if won else -0.4) + rng.gauss(0, 2.1)) * round_scale)),
        )

        if idx in outlier_popoff_indices:
            kills = rng.randint(31, 35)
            deaths = rng.randint(9, 11)
            assists = rng.randint(7, 11)
        elif idx in outlier_cold_indices:
            kills = rng.randint(6, 8)
            deaths = rng.randint(19, 21)
            assists = rng.randint(2, 4)

        first_kills = min(rounds_played, max(0, int(round(base_fk + (0.8 if won else -0.4) + rng.gauss(0, 1.1)))))
        first_deaths = min(rounds_played, max(0, int(round(2.1 + (-0.5 if won else 0.7) + rng.gauss(0, 1.0)))))

        adr = max(
            95.0,
            min(265.0, (kills / max(1, rounds_played)) * 145.0 + (assists * 2.1) + rng.gauss(22.0, 12.0)),
        )
        damage_dealt = int(round(adr * rounds_played))

        acs = int(
            round(
                max(
                    125.0,
                    min(
                        395.0,
                        120.0
                        + (kills / max(1, rounds_played)) * 185.0
                        + (first_kills * 6.0)
                        + (assists * 2.2)
                        + rng.gauss(0, 14.0),
                    ),
                )
            )
        )

        hs_target_rate = max(0.18, min(0.36, 0.255 + rng.gauss(0, 0.032)))
        shots_hit = max(kills * 2 + 8, int(round(kills * 3.1 + rng.randint(4, 15))))
        headshots = max(1, min(shots_hit, int(round(shots_hit * hs_target_rate))))
        shots_fired = max(shots_hit + 25, int(round(shots_hit / rng.uniform(0.24, 0.34))))
        headshot_pct = round((headshots / shots_hit) * 100.0, 1)

        duration_min = round(rounds_played * rng.uniform(1.62, 1.88), 1)
        kd_ratio = round(kills / max(1, deaths), 2)

        rank = "Ascendant 1" if idx < 22 else ("Ascendant 2" if idx < 50 else "Ascendant 3")
        game_mode = "Premier" if idx % 11 == 5 else "Competitive"

        # Inject minor realistic formatting variations on a subset of rows so ETL Clean & Standardise
        # visibly report genuine normalisation transformations without blocking validation.
        raw_map = map_name.lower() if idx % 13 == 2 else map_name
        raw_result = ("win" if won else "loss") if idx % 17 == 3 else ("Win" if won else "Loss")

        rows.append(
            {
                "match_id": f"FM-DEMO-{idx + 1:03d}",
                "match_date": current_date.isoformat(),
                "game_mode": game_mode,
                "map": raw_map,
                "agent": agent_name,
                "player": DEMO_PLAYER_NAME,
                "rank": rank,
                "match_result": raw_result,
                "rounds_played": rounds_played,
                "rounds_won": rounds_won,
                "rounds_lost": rounds_lost,
                "kills": kills,
                "deaths": deaths,
                "assists": assists,
                "kd_ratio": kd_ratio,
                "acs": acs,
                "damage_dealt": damage_dealt,
                "headshots": headshots,
                "shots_hit": shots_hit,
                "shots_fired": shots_fired,
                "headshot_rate": headshot_pct,
                "first_kills": first_kills,
                "first_deaths": first_deaths,
                "match_duration": duration_min,
            }
        )

    buf = io.StringIO()
    fieldnames = list(rows[0].keys())
    writer = csv.DictWriter(buf, fieldnames=fieldnames)
    writer.writeheader()
    writer.writerows(rows)
    return buf.getvalue().encode("utf-8")
