# FRAGMETRICS Schema Templates (No Preloaded Synthetic Data)

FRAGMETRICS does not ship or preload synthetic match datasets in the user interface.
These header-only CSV templates document the supported canonical column names for the three supported games:

- `template_valorant_matches.csv` — VALORANT (`agent`, `role` ∈ Duelist/Controller/Sentinel/Initiator, `map`, `weapon`, combat & shooting telemetry)
- `template_lol_matches.csv` — League of Legends (`champion`, `role` ∈ Top/Jungle/Mid/Bot / ADC/Support, `cs_per_min`, `gold_per_min`, `damage_dealt`)
- `template_overwatch_matches.csv` — Overwatch (`hero`, `role` ∈ Tank/Damage/Support, `damage_dealt`, `healing`, `match_duration`)
