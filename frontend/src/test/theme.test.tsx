import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ThemeProvider, useTheme } from "../theme/ThemeProvider";
import { applyLuminousChartTheme, getChartPalette } from "../theme/echartsTheme";
import { ACCENT_LIST, GAME_LIST } from "../theme/tokens";

function ThemeProbe() {
  const { gameId, themeMode, setThemeMode, resolvedTheme, accentId, setAccentId } = useTheme();
  return (
    <div>
      <span data-testid="game">{gameId}</span>
      <span data-testid="mode">{themeMode}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <span data-testid="accent">{accentId}</span>
      {ACCENT_LIST.map((a) => (
        <button key={a.id} onClick={() => setAccentId(a.id)}>
          accent-{a.id}
        </button>
      ))}
      <button onClick={() => setThemeMode("light")}>mode-light</button>
      <button onClick={() => setThemeMode("dark")}>mode-dark</button>
    </div>
  );
}

describe("ThemeProvider VALORANT-only black-first design system", () => {
  it("enforces VALORANT-only scope, complementary hover tokens, 6 accents, and dark/light modes", () => {
    render(
      <ThemeProvider>
        <ThemeProbe />
      </ThemeProvider>
    );

    expect(GAME_LIST.map((g) => g.id)).toEqual(["valorant"]);
    expect(screen.getByTestId("game")).toHaveTextContent("valorant");
    expect(document.documentElement.getAttribute("data-game")).toBe("valorant");

    const primary = document.documentElement.style.getPropertyValue("--game-primary");
    const hover = document.documentElement.style.getPropertyValue("--game-hover");
    expect(primary).toBeTruthy();
    expect(hover).toBeTruthy();
    expect(hover).not.toBe(primary);

    for (const a of ACCENT_LIST) {
      fireEvent.click(screen.getByText(`accent-${a.id}`));
      expect(screen.getByTestId("accent")).toHaveTextContent(a.id);
      expect(document.documentElement.getAttribute("data-accent")).toBe(a.id);
    }

    fireEvent.click(screen.getByText("mode-light"));
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    fireEvent.click(screen.getByText("mode-dark"));
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("enhances ECharts line and scatter series with luminous glow and hover emphasis without altering data values", () => {
    const palette = getChartPalette("valorant", "crimson_pulse", "dark");
    expect(palette.luminous.crimson).toBe("#FF3B4E");
    expect(palette.luminous.teal).toBe("#00F0D4");

    const styled = applyLuminousChartTheme(
      {
        series: [
          { name: "Match K/D", type: "line", data: [1.2, 1.8, 0.9] },
          { name: "Damage vs K/D", type: "scatter", data: [[2400, 1.2]] },
        ],
      },
      true,
      false
    );

    const series = styled.series as Array<Record<string, any>>;
    expect(series[0].data).toEqual([1.2, 1.8, 0.9]);
    expect(series[0].lineStyle.shadowBlur).toBeGreaterThanOrEqual(10);
    expect(series[0].itemStyle.shadowBlur).toBeGreaterThanOrEqual(8);
    expect(series[0].emphasis.scale).toBeGreaterThan(1);
    expect(series[0].emphasis.itemStyle.shadowBlur).toBeGreaterThan(series[0].itemStyle.shadowBlur);
    expect(series[1].data).toEqual([[2400, 1.2]]);
    expect(series[1].itemStyle.shadowBlur).toBeGreaterThanOrEqual(8);
  });
});
