import { useEffect, useRef } from "react";
import { useTheme } from "../theme/ThemeProvider";

declare global {
  interface Window {
    THREE?: unknown;
    VANTA?: {
      NET?: (opts: Record<string, unknown>) => {
        destroy?: () => void;
        resize?: () => void;
      };
    };
  }
}

function loadScriptOnce(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.getAttribute("data-loaded") === "true") {
        resolve();
        return;
      }
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error(`Failed loading ${src}`)), {
        once: true,
      });
      return;
    }
    const script = document.createElement("script");
    script.src = src;
    script.async = true;
    script.onload = () => {
      script.setAttribute("data-loaded", "true");
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed loading ${src}`));
    document.head.appendChild(script);
  });
}

function hexToNumber(hex: string): number {
  const clean = hex.replace("#", "");
  const parsed = Number.parseInt(clean, 16);
  return Number.isNaN(parsed) ? 0xe13b45 : parsed;
}

/**
 * Restrained Vanta.js NET background for the Landing Page hero only.
 * Cleans up on unmount and skips WebGL initialization under reduced-motion.
 */
export function VantaBackdrop() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const { gameMeta, resolvedTheme, reducedMotion } = useTheme();

  useEffect(() => {
    if (reducedMotion || !containerRef.current) return;

    let cancelled = false;
    let instance: { destroy?: () => void } | undefined;

    const init = async () => {
      try {
        // Basic WebGL availability guard
        const testCanvas = document.createElement("canvas");
        const gl =
          testCanvas.getContext("webgl") || testCanvas.getContext("experimental-webgl");
        if (!gl) return;

        await loadScriptOnce("/vendor/three.r134.min.js");
        await loadScriptOnce("/vendor/vanta.net.min.js");

        if (cancelled || !containerRef.current || !window.VANTA?.NET) return;

        const accentHex = resolvedTheme === "dark" ? gameMeta.accent : gameMeta.accentLight;
        const bgHex = resolvedTheme === "dark" ? "#0A0B0E" : "#F4F5F7";

        instance = window.VANTA.NET({
          el: containerRef.current,
          THREE: window.THREE,
          mouseControls: true,
          touchControls: false,
          gyroControls: false,
          minHeight: 200,
          minWidth: 200,
          scale: 1.0,
          scaleMobile: 1.0,
          color: hexToNumber(accentHex),
          backgroundColor: hexToNumber(bgHex),
          points: 8.0,
          maxDistance: 21.0,
          spacing: 19.0,
          showDots: true,
        });
      } catch {
        // Static CSS ambient gradient remains as graceful fallback
      }
    };

    void init();

    return () => {
      cancelled = true;
      try {
        instance?.destroy?.();
      } catch {
        // ignore cleanup errors
      }
    };
  }, [gameMeta.accent, gameMeta.accentLight, resolvedTheme, reducedMotion]);

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      style={{
        position: "absolute",
        inset: 0,
        opacity: resolvedTheme === "dark" ? 0.36 : 0.16,
        pointerEvents: "none",
        zIndex: 0,
      }}
    />
  );
}
