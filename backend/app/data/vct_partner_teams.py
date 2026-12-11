"""
Structured VCT Partner Teams Registry sourced from the official VALORANT Esports partner directory:
https://valorantesports.com/en-GB/partner-teams
Verified 32 partner teams across VCT Americas, VCT CN, VCT EMEA, and VCT Pacific.
"""

from typing import List
from pydantic import BaseModel


PARTNER_DIRECTORY_URL = "https://valorantesports.com/en-GB/partner-teams"
LAST_VERIFIED_DATE = "2026-12-09"


class VctPartnerTeam(BaseModel):
    team_id: str
    team_name: str
    team_abbreviation: str
    official_logo: str
    official_team_url: str
    source_url: str
    last_verified: str


class VctRegionGroup(BaseModel):
    region_id: str
    region_name: str
    region_short: str
    accent_color: str
    teams: List[VctPartnerTeam]


def _team(
    team_id: str,
    team_name: str,
    abbr: str,
    logo: str,
    slug: str,
    custom_url: str = "",
) -> VctPartnerTeam:
    return VctPartnerTeam(
        team_id=team_id,
        team_name=team_name,
        team_abbreviation=abbr,
        official_logo=logo,
        official_team_url=custom_url or f"https://valorantesports.com/en-GB/teams/{slug}",
        source_url=PARTNER_DIRECTORY_URL,
        last_verified=LAST_VERIFIED_DATE,
    )


VCT_REGIONS: List[VctRegionGroup] = [
    VctRegionGroup(
        region_id="americas",
        region_name="VCT AMERICAS",
        region_short="Americas",
        accent_color="#FF6B1A",
        teams=[
            _team("105748037960121143", "100 Thieves", "100T", "https://static.lolesports.com/teams/1644966311613_100TVAL.png", "100-thieves"),
            _team("109693581348361082", "G2 Esports", "G2", "https://static.lolesports.com/teams/1675329807714_G2-Esports-Logo1.png", "g2-esports"),
            _team("105795169135808312", "KRÜ Visa", "KRU", "https://static.lolesports.com/teams/1630017626481_kru.png", "kru-visa"),
            _team("107569031521600956", "Leviatán Esports", "LEV", "https://static.lolesports.com/teams/1644148043034_Leviatncolor.png", "leviatan-esports"),
            _team("107568473501146350", "LOUD", "LOUD", "https://static.lolesports.com/teams/1644060140569_LOUDGreen.png", "loud"),
            _team("107867879144519896", "MIBR", "MIBR", "https://static.lolesports.com/teams/1648844013086_mibr_white-logo.png", "mibr"),
            _team("105665864352801479", "NRG", "NRG", "https://static.lolesports.com/teams/1731490666442_NRGWHT.png", "nrg"),
            _team("105665869861005803", "Sentinels", "SEN", "https://static.lolesports.com/teams/1739254422982_sent.png", "sentinels"),
        ],
    ),
    VctRegionGroup(
        region_id="cn",
        region_name="VCT CN",
        region_short="China",
        accent_color="#E13B45",
        teams=[
            _team("111876207715505921", "ALL GAMERS", "AG", "https://static.lolesports.com/teams/1707126806655_AG.png", "all-gamers"),
            _team("111876214174885735", "Bilibili Gaming", "BLG", "https://static.lolesports.com/teams/1707126028220_BLG.png", "bilibili-gaming"),
            _team("108354614875563506", "EDward Gaming", "EDG", "https://static.lolesports.com/teams/1735920597800_edg1.png", "edward-gaming"),
            _team("111876233288577273", "JD GAMING", "JDG", "https://static.lolesports.com/teams/1707126862498_JDG.png", "jdg-esports"),
            _team("111876253540376640", "Trace Esports", "TE", "https://static.lolesports.com/teams/1736345448590_TE.png", "trace-esports"),
            _team("111876260582722949", "TYLOO GAMING", "TYL", "https://static.lolesports.com/teams/1776403069581_TYLLOGO.png", "tyloo-gaming"),
            _team("115106558301062052", "Weibo Gaming", "WBG", "https://static.lolesports.com/teams/1791941166934_weibo-white.png", "weibo-gaming"),
            _team("113462519036474931", "Xi Lai Gaming", "XLG", "https://static.lolesports.com/teams/1735920774181_XLGA.PNG", "xilai-gaming"),
        ],
    ),
    VctRegionGroup(
        region_id="emea",
        region_name="VCT EMEA",
        region_short="EMEA",
        accent_color="#B7E62E",
        teams=[
            _team("105720670428286588", "BBL Esports", "BBL", "https://static.lolesports.com/teams/1674060310685_BBL-GOLD-EMBLEM1.png", "bbl"),
            _team("105680972836508184", "FNATIC", "FNC", "https://static.lolesports.com/teams/1644542427486_download37.png", "fnatic"),
            _team("105720659034682989", "FUT Esports", "FUT", "https://static.lolesports.com/teams/1644342678681_FUT_VRL_DARK.png", "futbolist"),
            _team("111314870182192846", "Gentle Mates", "M8", "https://static.lolesports.com/teams/1772419824776_M8-Logo.png", "gentle-mates"),
            _team("107725036818661964", "Karmine Corp", "KC", "https://static.lolesports.com/teams/1651626649159_download1.png", "karmine-corp"),
            _team("105720661472213019", "Team Heretics", "TH", "https://static.lolesports.com/teams/1674060672534_600px-Team_Heretics_2022_allmode1.png", "team-heretics"),
            _team("105680979207807916", "Team Liquid", "TL", "https://static.lolesports.com/teams/1637252586938_teamliquid.png", "team-liquid"),
            _team("105680982295970515", "Team Vitality", "VIT", "https://static.lolesports.com/teams/1722030793680_VITALITY_YELLOW.png", "team-vitality"),
        ],
    ),
    VctRegionGroup(
        region_id="pacific",
        region_name="VCT PACIFIC",
        region_short="Pacific",
        accent_color="#22D3C0",
        teams=[
            _team("105766677542159944", "Crazy Raccoon", "CR", "https://static.lolesports.com/teams/1791938015739_CR-white.png", "crazy-raccoon"),
            _team("105779540942702969", "FULL SENSE", "FS", "https://static.lolesports.com/teams/1705915075330_FULLSENSE.png", "full-sense"),
            _team("115106570237705116", "GAM Esports", "GAM", "https://static.lolesports.com/teams/1791941060590_GAM-white.png", "gam-esports"),
            _team("108354611805196127", "Gen.G", "GEN", "https://static.lolesports.com/teams/1775114509356_GENGLOGO_GOLD.png", "geng-esports", custom_url="https://geng.gg/pages/valorant"),
            _team("105795137629057449", "Paper Rex", "PRX", "https://pprx.team/media/site/f1dbb970e2-1768389280/prx-logo.webp", "paper-rex", custom_url="https://pprx.team/teams/valorant"),
            _team("108276637165440022", "Rex Regum Qeon", "RRQ", "https://static.lolesports.com/teams/1652170365530_VCT22_RexRegumQeon_Logo_WhiteLarge.png", "rex-regum-qeon"),
            _team("105665874957630302", "T1", "T1", "https://static.lolesports.com/teams/1677137430839_T1_infoboximage1.png", "t1"),
            _team("105766670917275343", "ZETA DIVISION", "ZETA", "https://static.lolesports.com/teams/1630017899610_zeta.png", "zeta-division"),
        ],
    ),
]
