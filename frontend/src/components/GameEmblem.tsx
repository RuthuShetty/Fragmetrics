import { GAME_REGISTRY, type GameId } from "../config/games";
import kuroLogoTransparent from "../assets/logos/kuro-logo-transparent.png";

interface GameLogoProps {
  gameId: GameId;
  size?: number;
  className?: string;
}

/**
 * Renders the user-supplied official logo asset for VALORANT,
 * preserving natural aspect ratio without distortion.
 */
export function GameLogo({ gameId, size = 20, className = "" }: GameLogoProps) {
  const game = GAME_REGISTRY[gameId];
  return (
    <span
      className={className}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: "4px",
        overflow: "hidden",
        flexShrink: 0,
        backgroundColor: "#0a0b0e",
      }}
    >
      <img
        src={game.logoSrc}
        alt={`${game.name} logo`}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          display: "block",
        }}
      />
    </span>
  );
}

export function GameEmblem({ gameId, size = 18 }: { gameId: GameId; size?: number; color?: string }) {
  return <GameLogo gameId={gameId} size={size} />;
}

/**
 * Renders the official FRAGMETRICS pixel-art calico cat Kuro logo on a clean transparent background,
 * preserving crisp pixel edges and natural 959:633 aspect ratio without distortion.
 */
export function FragmetricsLogo({ size = 30 }: { size?: number }) {
  return (
    <img
      src={kuroLogoTransparent}
      alt="FRAGMETRICS Kuro logo"
      height={size}
      style={{
        height: size,
        width: "auto",
        objectFit: "contain",
        imageRendering: "pixelated",
        display: "block",
        flexShrink: 0,
      }}
    />
  );
}
