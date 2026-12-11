import { useEffect, useState, type RefObject } from "react";

interface Options {
  primaryMinimum: number;
  secondaryMinimum: number;
  gap: number;
  preferredWidth?: number;
  maxHeightDifference?: number;
}

interface Fit {
  primary: number | null;
  expand: boolean;
}

/** Measure the unzoomed tracks. Their intrinsic width and height do not depend on the chosen columns. */
export function useOrganizationChartFit(
  ref: RefObject<HTMLDivElement | null>,
  {
    primaryMinimum,
    secondaryMinimum,
    gap,
    preferredWidth = Number.POSITIVE_INFINITY,
    maxHeightDifference = Number.POSITIVE_INFINITY
  }: Options
) {
  const [fit, setFit] = useState<Fit>({ primary: null, expand: false });

  useEffect(() => {
    const container = ref.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    let frame = 0;
    let tracks: HTMLElement[] = [];
    const measure = () => {
      const panes = [...container.querySelectorAll(":scope > [data-org-chart-layout] > [data-org-chart-pane]")];
      const charts = panes.map((pane) => [...pane.querySelectorAll<HTMLElement>("[data-org-chart-content]")]);
      const observed = charts.flat();
      if (tracks.length !== observed.length || tracks.some((track, index) => track !== observed[index])) {
        tracks.forEach((track) => observer.unobserve(track));
        tracks = observed;
        tracks.forEach((track) => observer.observe(track));
      }

      const widths = charts.map((group) => Math.max(0, ...group.map((track) => track.offsetWidth)));
      const heights = charts.map((group) => group.reduce((sum, track) => sum + track.offsetHeight, 0));
      const available = Math.min(container.clientWidth, preferredWidth);
      const first = Math.max(primaryMinimum, widths[0] ?? 0);
      const second = Math.max(secondaryMinimum, widths[1] ?? 0);
      const paired =
        panes.length === 2 &&
        first + second + gap <= available &&
        Math.abs(heights[0]! - heights[1]!) <= maxHeightDifference;
      const primary = paired
        ? Math.min(available - gap - second, Math.max(first, Math.round((available - gap) * 0.4)))
        : null;
      const expand = container.clientWidth > available && widths.some((width) => width > available);
      setFit((current) => (current.primary === primary && current.expand === expand ? current : { primary, expand }));
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        measure();
      });
    };
    const observer = new ResizeObserver(schedule);
    observer.observe(container);
    const mutations = new MutationObserver(schedule);
    mutations.observe(container, { childList: true, subtree: true });
    schedule();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      mutations.disconnect();
    };
  }, [ref, gap, maxHeightDifference, preferredWidth, primaryMinimum, secondaryMinimum]);

  return fit;
}
