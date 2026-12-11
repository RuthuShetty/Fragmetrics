import valorantLogo from "../assets/logos/valorant-logo.png";
import vctAmericasLogo from "../assets/regions/vct-americas.png";
import vctCnLogo from "../assets/regions/vct-cn.png";
import vctEmeaLogo from "../assets/regions/vct-emea.png";
import vctPacificLogo from "../assets/regions/vct-pacific.png";

export type GameId = "valorant";

export interface GameVisualMeta {
  id: GameId;
  name: string;
  shortName: string;
  publisher: string;
  genre: string;
  esportsCircuit: string;
  esportsRegions: readonly string[];
  roles: readonly string[];
  entityLabel: string;
  entityField: string;
  logoSrc: string;
  styleTag: string;
  tagline: string;
  accent: string;
  accentLight: string;
  secondary: string;
  hover: string;
  hoverLight: string;
  highlight: string;
  ambient: string;
  chartSeries: [string, string, string, string];
  identifierHint: string;
  apiNote: string;
}

export const SUPPORTED_GAME_IDS = ["valorant"] as const;

export const GAME_REGISTRY: Record<GameId, GameVisualMeta> = {
  valorant: {
    id: "valorant",
    name: "VALORANT",
    shortName: "VAL",
    publisher: "Riot Games",
    genre: "Tactical FPS",
    esportsCircuit: "VCT",
    esportsRegions: ["Americas", "EMEA", "Pacific", "China"],
    roles: ["Duelist", "Controller", "Sentinel", "Initiator"],
    entityLabel: "Agent",
    entityField: "agent",
    logoSrc: valorantLogo,
    styleTag: "Sharp Geometric Tactical",
    tagline: "Round economy, first-blood deltas, agent utility, and VCT competitive intelligence.",
    accent: "#E13B45",
    accentLight: "#C8232E",
    secondary: "#A8242C",
    hover: "#22D3C0",
    hoverLight: "#0D8579",
    highlight: "#FF5A64",
    ambient: "rgba(225, 59, 69, 0.055)",
    chartSeries: ["#E13B45", "#22D3C0", "#3DD68C", "#8B98A8"],
    identifierHint: "Email Account + Match Logs",
    apiNote:
      "Personal analytics runs on user-uploaded CSV and Excel VALORANT datasets with 9-stage ETL and optional PostgreSQL persistence.",
  },
};

export const GAME_LIST: GameVisualMeta[] = [GAME_REGISTRY.valorant];

export function isSupportedGameId(id: string | undefined | null): id is GameId {
  return id === "valorant";
}

export const VCT_REGION_LOGOS: Record<string, string> = {
  americas: vctAmericasLogo,
  cn: vctCnLogo,
  emea: vctEmeaLogo,
  pacific: vctPacificLogo,
};
