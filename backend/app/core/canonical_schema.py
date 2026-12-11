"""Canonical data schema and field catalog for FRAGMETRICS."""

from typing import Dict, List
from pydantic import BaseModel


class CanonicalFieldDef(BaseModel):
    name: str
    domain: str
    expected_type: str  # "string" | "number" | "integer" | "date" | "outcome"
    description: str
    non_negative: bool = False


CANONICAL_FIELDS: List[CanonicalFieldDef] = [
    # Match
    CanonicalFieldDef(name="match_id", domain="Match", expected_type="string", description="Unique match or game identifier"),
    CanonicalFieldDef(name="match_date", domain="Match", expected_type="date", description="Match timestamp or calendar date"),
    CanonicalFieldDef(name="game_mode", domain="Match", expected_type="string", description="Competitive, Unrated, Hardpoint, Ranked, etc."),
    CanonicalFieldDef(name="map_name", domain="Match", expected_type="string", description="Map, arena, or battleground name"),
    CanonicalFieldDef(name="match_duration", domain="Match", expected_type="number", description="Match length (minutes or seconds)", non_negative=True),
    CanonicalFieldDef(name="patch_version", domain="Match", expected_type="string", description="Game patch or version string"),
    # Player
    CanonicalFieldDef(name="player_id", domain="Player", expected_type="string", description="Unique player account identifier"),
    CanonicalFieldDef(name="player_name", domain="Player", expected_type="string", description="Player display name / IGN / handle"),
    CanonicalFieldDef(name="team_id", domain="Player", expected_type="string", description="Team identifier"),
    CanonicalFieldDef(name="team_name", domain="Player", expected_type="string", description="Team or squad name"),
    CanonicalFieldDef(name="role", domain="Player", expected_type="string", description="In-game role (Duelist, Jungle, Support, Tank, etc.)"),
    CanonicalFieldDef(name="rank", domain="Player", expected_type="string", description="Competitive rank or tier"),
    # Combat
    CanonicalFieldDef(name="kills", domain="Combat", expected_type="number", description="Eliminations / kills", non_negative=True),
    CanonicalFieldDef(name="deaths", domain="Combat", expected_type="number", description="Deaths", non_negative=True),
    CanonicalFieldDef(name="assists", domain="Combat", expected_type="number", description="Assists", non_negative=True),
    CanonicalFieldDef(name="damage_dealt", domain="Combat", expected_type="number", description="Total damage dealt", non_negative=True),
    CanonicalFieldDef(name="damage_received", domain="Combat", expected_type="number", description="Total damage taken", non_negative=True),
    # Shooting
    CanonicalFieldDef(name="headshots", domain="Shooting", expected_type="number", description="Headshot count", non_negative=True),
    CanonicalFieldDef(name="shots_fired", domain="Shooting", expected_type="number", description="Total shots fired", non_negative=True),
    CanonicalFieldDef(name="shots_hit", domain="Shooting", expected_type="number", description="Total shots landed", non_negative=True),
    CanonicalFieldDef(name="headshot_rate", domain="Shooting", expected_type="number", description="Precomputed headshot percentage (0-100)", non_negative=True),
    CanonicalFieldDef(name="accuracy", domain="Shooting", expected_type="number", description="Precomputed shooting accuracy percentage (0-100)", non_negative=True),
    # Game Entities
    CanonicalFieldDef(name="weapon_name", domain="Game Entities", expected_type="string", description="Weapon name"),
    CanonicalFieldDef(name="agent", domain="Game Entities", expected_type="string", description="VALORANT Agent"),
    CanonicalFieldDef(name="champion", domain="Game Entities", expected_type="string", description="League of Legends Champion"),
    CanonicalFieldDef(name="hero", domain="Game Entities", expected_type="string", description="Overwatch Hero"),
    # Outcomes
    CanonicalFieldDef(name="match_result", domain="Outcomes", expected_type="outcome", description="Win / Loss / Draw outcome"),
    CanonicalFieldDef(name="rounds_played", domain="Outcomes", expected_type="number", description="Total rounds played", non_negative=True),
    CanonicalFieldDef(name="rounds_won", domain="Outcomes", expected_type="number", description="Rounds won", non_negative=True),
    CanonicalFieldDef(name="rounds_lost", domain="Outcomes", expected_type="number", description="Rounds lost", non_negative=True),
    CanonicalFieldDef(name="placement", domain="Outcomes", expected_type="number", description="Match placement rank", non_negative=True),
    CanonicalFieldDef(name="objectives", domain="Outcomes", expected_type="number", description="Objective captures / plants / points", non_negative=True),
    # Events & Rounds
    CanonicalFieldDef(name="round_number", domain="Events", expected_type="integer", description="Round index within match", non_negative=True),
    CanonicalFieldDef(name="event_timestamp", domain="Events", expected_type="string", description="Event timestamp within match/round"),
    CanonicalFieldDef(name="event_type", domain="Events", expected_type="string", description="Event category (kill, plant, defuse, etc.)"),
    # Optional Game-Specific Telemetry
    CanonicalFieldDef(name="rating", domain="Telemetry", expected_type="number", description="Match rating / ACS / performance index", non_negative=True),
    CanonicalFieldDef(name="cs_per_min", domain="Telemetry", expected_type="number", description="Creep score per minute (LoL)", non_negative=True),
    CanonicalFieldDef(name="gold_per_min", domain="Telemetry", expected_type="number", description="Gold earned per minute (LoL)", non_negative=True),
    CanonicalFieldDef(name="healing", domain="Telemetry", expected_type="number", description="Healing output (Overwatch)", non_negative=True),
    CanonicalFieldDef(name="first_kills", domain="Telemetry", expected_type="number", description="Opening kills", non_negative=True),
    CanonicalFieldDef(name="first_deaths", domain="Telemetry", expected_type="number", description="Opening deaths", non_negative=True),
]

CANONICAL_FIELD_MAP: Dict[str, CanonicalFieldDef] = {f.name: f for f in CANONICAL_FIELDS}
