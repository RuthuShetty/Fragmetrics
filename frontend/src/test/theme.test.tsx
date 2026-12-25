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
      const glow = document.documentElement.style.getPropertyValue("--user-accent-glow");
      expect(glow).toContain("0 0 14px");
    }

    fireEvent.click(screen.getByText("mode-light"));
    expect(screen.getByTestId("resolved")).toHaveTextContent("light");
    expect(document.documentElement.getAttribute("data-theme")).toBe("light");

    fireEvent.click(screen.getByText("mode-dark"));
    expect(screen.getByTestId("resolved")).toHaveTextContent("dark");
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark");
  });

  it("enhances all ECharts line and scatter series with luminous glow while preserving exact data values", () => {
    const palette = getChartPalette("valorant", "crimson_pulse", "dark");
    expect(palette.luminous.crimson).toBe("#FF3B4E");
    expect(palette.luminous.teal).toBe("#00F5DC");
    expect(palette.luminous.green).toBe("#2EFF9F");
    expect(palette.luminous.amber).toBe("#FFC23C");

    const styled = applyLuminousChartTheme(
      {
        series: [
          { name: "Match K/D", type: "line", lineStyle: { color: "#E13B45" }, data: [1.2, 1.8, 0.9] },
          { name: "Rolling K/D", type: "line", lineStyle: { color: "#22D3C0" }, data: [1.1, 1.4, 1.3] },
          { name: "Damage vs K/D", type: "scatter", itemStyle: { color: "#3DD68C" }, data: [[2400, 1.2]] },
        ],
      },
      true,
      false
    );

    const series = styled.series as Array<Record<string, any>>;
    // Crimson series gets upgraded luminous colour + glow without changing values
    expect(series[0].data).toEqual([1.2, 1.8, 0.9]);
    expect(series[0].lineStyle.color).toBe("#FF3B4E");
    expect(series[0].lineStyle.shadowBlur).toBeGreaterThanOrEqual(12);
    expect(series[0].itemStyle.shadowBlur).toBeGreaterThanOrEqual(10);
    expect(series[0].emphasis.itemStyle.shadowBlur).toBeGreaterThan(series[0].itemStyle.shadowBlur);

    // Teal line series gets luminous colour, glow, and hover emphasis
    expect(series[1].data).toEqual([1.1, 1.4, 1.3]);
    expect(series[1].lineStyle.color).toBe("#00F5DC");
    expect(series[1].lineStyle.shadowBlur).toBeGreaterThanOrEqual(12);
    expect(series[1].itemStyle.shadowBlur).toBeGreaterThanOrEqual(10);
    expect(series[1].emphasis.scale).toBeGreaterThan(1);
    expect(series[1].emphasis.itemStyle.shadowBlur).toBeGreaterThan(series[1].itemStyle.shadowBlur);

    // Scatter series gets luminous colour and glow
    expect(series[2].data).toEqual([[2400, 1.2]]);
    expect(series[2].itemStyle.color).toBe("#2EFF9F");
    expect(series[2].itemStyle.shadowBlur).toBeGreaterThanOrEqual(10);
  });
});
