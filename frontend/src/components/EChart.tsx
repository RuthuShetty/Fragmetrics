import { useEffect, useRef } from "react";
import * as echarts from "echarts";
import type { EChartsOption } from "echarts";
import { useTheme } from "../theme/ThemeProvider";
import { applyLuminousChartTheme } from "../theme/echartsTheme";

interface EChartProps {
  option: EChartsOption;
  height?: number | string;
  className?: string;
  ariaLabel?: string;
}

export function EChart({
  option,
  height = 260,
  className = "",
  ariaLabel = "Interactive analytics chart",
}: EChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const instanceRef = useRef<echarts.ECharts | null>(null);
  const { reducedMotion, resolvedTheme } = useTheme();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer: "canvas" });
    instanceRef.current = chart;

    const observer =
      typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(() => {
            chart.resize();
          })
        : null;
    observer?.observe(el);

    const onResize = () => chart.resize();
    window.addEventListener("resize", onResize);

    return () => {
      window.removeEventListener("resize", onResize);
      observer?.disconnect();
      chart.dispose();
      instanceRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = instanceRef.current;
    if (!chart) return;
    const styled = applyLuminousChartTheme(
      option,
      resolvedTheme === "dark",
      reducedMotion
    );
    chart.setOption(styled, { notMerge: true });
  }, [option, reducedMotion, resolvedTheme]);

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      className={className}
      style={{ width: "100%", maxWidth: "100%", height, overflow: "hidden" }}
    />
  );
}
