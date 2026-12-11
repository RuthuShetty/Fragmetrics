"""Central VALORANT game registry and visual/metric configuration."""

from typing import Dict, List, Optional
from pydantic import BaseModel


class GamePalette(BaseModel):
    primary: str
    secondary: str
    hover: str
    highlight: str
    accent_soft: str
    glow: str
    positive: str
    negative: str
    style_tag: str


class GameIdentifierSpec(BaseModel):
    fields: List[str]
    example: str
    hint: str


class GameProfile(BaseModel):
    id: str
    name: str
    short_name: str
    publisher: str
    genre: str
    esports_circuit: str
    description: str
    entity_label: str
    entity_field: str
    default_maps: List[str]
    roles: List[str]
    esports_regions: List[str]
    key_metrics: List[str]
    detection_keywords: List[str]
    identifier_spec: GameIdentifierSpec
    palette: GamePalette
    api_status: str
    api_note: str


GAME_PROFILES: Dict[str, GameProfile] = {
    "valorant": GameProfile(
        id="valorant",
        name="VALORANT",
        short_name="VAL",
        publisher="Riot Games",
        genre="Tactical FPS",
        esports_circuit="VCT",
        description="5v5 character-based tactical shooter focused on round economy, agent utility, and precision gunplay.",
        entity_label="Agent",
        entity_field="agent",
        default_maps=[
            "Ascent",
            "Bind",
            "Haven",
            "Split",
            "Lotus",
            "Sunset",
            "Abyss",
            "Pearl",
            "Breeze",
            "Icebox",
            "Fracture",
            "Corrode",
        ],
        roles=["Duelist", "Controller", "Sentinel", "Initiator"],
        esports_regions=["Americas", "EMEA", "Pacific", "China"],
        key_metrics=["Rank", "ACS / Rating", "K/D", "KDA", "HS%", "ADR", "Win Rate", "First Kills"],
        detection_keywords=[
            "agent",
            "acs",
            "adr",
            "kast",
            "headshot",
            "vandal",
            "phantom",
            "ascent",
            "bind",
            "haven",
            "valorant",
            "first_kills",
            "rounds_played",
        ],
        identifier_spec=GameIdentifierSpec(
            fields=["riot_id", "tagline", "region"],
            example="f0rsakeN#PRX (Pacific)",
            hint="Riot ID + Tagline + Shard Region (americas, emea, pacific, china)",
        ),
        palette=GamePalette(
            primary="#E13B45",
            secondary="#A8242C",
            hover="#22D3C0",
            highlight="#FF5A64",
            accent_soft="rgba(225, 59, 69, 0.14)",
            glow="rgba(225, 59, 69, 0.22)",
            positive="#3DD68C",
            negative="#E13B45",
            style_tag="Sharp Geometric Tactical",
        ),
        api_status="restricted",
        api_note="Official Riot val-match-v1 access requires Riot Sign On (RSO) user consent and approved production credentials.",
    ),
}

SUPPORTED_GAME_IDS = tuple(GAME_PROFILES.keys())


def list_game_profiles() -> List[GameProfile]:
    return list(GAME_PROFILES.values())


def get_game_profile(game_id: str) -> Optional[GameProfile]:
    return GAME_PROFILES.get(game_id.lower())
