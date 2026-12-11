import { useEffect, useState } from "react";

export function SafeMedia({
  src,
  alt,
  fallback,
  size = 44,
}: {
  src: string | null | undefined;
  alt: string;
  fallback: string;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (!src || broken) {
    return (
      <span
        className="mono"
        aria-label={alt}
        style={{
          width: size,
          height: size,
          borderRadius: "6px",
          border: "1px solid var(--border-strong)",
          background: "var(--bg-elevated)",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          fontWeight: 700,
          fontSize: Math.max(10, Math.round(size * 0.28)),
          color: "var(--game-primary)",
          flexShrink: 0,
        }}
      >
        {fallback.slice(0, 3).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="eager"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      style={{
        width: size,
        height: size,
        objectFit: "contain",
        borderRadius: "6px",
        border: "1px solid var(--border-strong)",
        background: "#0d0f14",
        padding: "2px",
        flexShrink: 0,
      }}
    />
  );
}
