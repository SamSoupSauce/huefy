import { useCallback, useEffect, useRef, useState } from "react";
import type { Theme } from "@/shared/model/models";

export const readNowMs = () => {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    try {
      return performance.now();
    } catch {
      return Date.now();
    }
  }
  return Date.now();
};

export const readInitialLoadMs = (): number | null => {
  if (typeof performance === "undefined") return null;
  if (typeof performance.getEntriesByType !== "function") return null;
  try {
    const navigation = performance.getEntriesByType("navigation")[0] as
      PerformanceNavigationTiming | undefined;
    return navigation?.domContentLoadedEventEnd ?? null;
  } catch {
    return null;
  }
};

export const useThemePerformance = (theme: Theme) => {
  const [initialLoadMs, setInitialLoadMs] = useState<number | null>(() => readInitialLoadMs());
  const [lastThemeApplyMs, setLastThemeApplyMs] = useState<number | null>(null);
  const updateStartedAtRef = useRef<number | null>(null);

  const markThemeMutationStart = useCallback(() => {
    updateStartedAtRef.current = readNowMs();
  }, []);

  useEffect(() => {
    if (initialLoadMs !== null) return;
    if (typeof window === "undefined") return;
    if (typeof window.requestAnimationFrame !== "function") {
      const timeoutId = window.setTimeout(() => {
        setInitialLoadMs(readNowMs());
      }, 0);
      return () => {
        window.clearTimeout(timeoutId);
      };
    }

    const started = readNowMs();
    const rafId = window.requestAnimationFrame(() => {
      setInitialLoadMs(readNowMs() - started);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [initialLoadMs]);

  useEffect(() => {
    const started = updateStartedAtRef.current;
    if (started === null) return;

    updateStartedAtRef.current = null;
    if (typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") {
      setLastThemeApplyMs(readNowMs() - started);
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      setLastThemeApplyMs(readNowMs() - started);
    });

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [theme]);

  return {
    initialLoadMs,
    lastThemeApplyMs,
    markThemeMutationStart,
  };
};
