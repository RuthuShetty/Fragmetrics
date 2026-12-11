"""Fetch verified character/agent/hero registries from valorant-api.com, Riot Data Dragon, and OverFast API."""

import json
from datetime import date
from pathlib import Path
import httpx


def main() -> None:
    today = date.today().isoformat()
    registry: dict = {"valorant": [], "lol": [], "overwatch": []}

    with httpx.Client(timeout=20.0) as client:
        # 1. VALORANT playable agents
        r_val = client.get("https://valorant-api.com/v1/agents?isPlayableCharacter=true").json()
        for a in r_val.get("data", []):
            role_name = (a.get("role") or {}).get("displayName", "Duelist")
            registry["valorant"].append(
                {
                    "game_id": "valorant",
                    "character_id": a["uuid"],
                    "slug": a["displayName"].lower().replace("/", "").replace(" ", "_"),
                    "name": a["displayName"],
                    "role": role_name,
                    "image_url": a.get("displayIcon") or a.get("bustPortrait"),
                    "source_url": f"https://valorant-api.com/v1/agents/{a['uuid']}",
                    "last_verified": today,
                }
            )

        # 2. League of Legends champions via Riot Data Dragon
        versions = client.get("https://ddragon.leagueoflegends.com/api/versions.json").json()
        latest = versions[0]
        r_lol = client.get(
            f"https://ddragon.leagueoflegends.com/cdn/{latest}/data/en_US/champion.json"
        ).json()
        tag_to_role = {
            "Fighter": "Top",
            "Tank": "Top",
            "Assassin": "Mid",
            "Mage": "Mid",
            "Marksman": "Bot / ADC",
            "Support": "Support",
        }
        for cid, ch in r_lol.get("data", {}).items():
            tags = ch.get("tags") or []
            role = tag_to_role.get(tags[0], "Mid") if tags else "Mid"
            registry["lol"].append(
                {
                    "game_id": "lol",
                    "character_id": cid,
                    "slug": cid.lower(),
                    "name": ch["name"],
                    "role": role,
                    "image_url": f"https://ddragon.leagueoflegends.com/cdn/{latest}/img/champion/{cid}.png",
                    "source_url": f"https://ddragon.leagueoflegends.com/cdn/{latest}/data/en_US/champion/{cid}.json",
                    "last_verified": today,
                }
            )

        # 3. Overwatch heroes via OverFast API
        r_ow = client.get("https://overfast-api.tekrop.fr/heroes").json()
        ow_role_map = {"tank": "Tank", "damage": "Damage", "support": "Support"}
        for h in r_ow:
            registry["overwatch"].append(
                {
                    "game_id": "overwatch",
                    "character_id": h["key"],
                    "slug": h["key"],
                    "name": h["name"],
                    "role": ow_role_map.get(str(h.get("role", "")).lower(), "Damage"),
                    "image_url": h.get("portrait"),
                    "source_url": f"https://overfast-api.tekrop.fr/heroes/{h['key']}",
                    "last_verified": today,
                }
            )

    out_path = Path(__file__).resolve().parent / "characters.json"
    out_path.write_text(json.dumps(registry, indent=2), encoding="utf-8")
    print(
        "CHARACTER_REGISTRY_BUILT:",
        {k: len(v) for k, v in registry.items()},
        "LOL_PATCH:",
        latest,
    )


if __name__ == "__main__":
    main()
