import { Suspense, lazy, startTransition, useEffect, useState } from "react";
import { isRunningInVsCodeWebview } from "@/shared/infra/vscodeBridge";
import { applyDocumentLocale, loadDisplayLocale } from "@/shared/infra/storage";
import { useTranslator } from "@/app/locale/useTranslator";
import {
  PRODUCT_ROUTE_CHANGE_EVENT,
  readProductRoute,
  resolveLegacyFeedCanonicalHref,
} from "@/product/productRoute";
import { ErrorBoundary } from "@/shared/ui";
import { revalidatePreloadedAssets, withPreloadRecovery } from "@/app/revalidatePreloadedAssets";

const App = lazy(withPreloadRecovery(() => import("@/app/App")));
const FeedLanding = lazy(
  withPreloadRecovery(() =>
    import("@/product/FeedLanding").then((module) => ({ default: module.FeedLanding })),
  ),
);
const ProfilePage = lazy(
  withPreloadRecovery(() =>
    import("@/product/ProfilePage").then((module) => ({ default: module.ProfilePage })),
  ),
);
const ThemeDetail = lazy(
  withPreloadRecovery(() =>
    import("@/product/ThemeDetail").then((module) => ({ default: module.ThemeDetail })),
  ),
);
const WebviewShell = lazy(() =>
  import("@/product/WebviewShell").then((module) => ({ default: module.WebviewShell })),
);

export function LandingRoot() {
  const [route, setRoute] = useState(() => readProductRoute());
  const [recoveryKey, setRecoveryKey] = useState(0);

  useEffect(() => {
    const normalizeLegacyRoute = () => {
      const canonical = resolveLegacyFeedCanonicalHref(window.location);
      if (canonical && typeof window.history?.replaceState === "function") {
        window.history.replaceState(null, "", canonical);
      }
    };
    const syncRoute = () => {
      normalizeLegacyRoute();
      startTransition(() => {
        setRoute(readProductRoute());
      });
    };
    normalizeLegacyRoute();
    window.addEventListener("popstate", syncRoute);
    window.addEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncRoute);
    return () => {
      window.removeEventListener("popstate", syncRoute);
      window.removeEventListener(PRODUCT_ROUTE_CHANGE_EVENT, syncRoute);
    };
  }, []);

  const inWebview = isRunningInVsCodeWebview();
  const displayLocale = loadDisplayLocale();
  const t = useTranslator(displayLocale);

  useEffect(() => {
    applyDocumentLocale(displayLocale);
  }, [displayLocale]);

  const renderSurface = () => {
    if (inWebview) {
      return <WebviewShell />;
    }
    if (route.variant === "studio") {
      return <App />;
    }
    if (route.variant === "feed") {
      return <FeedLanding />;
    }
    if (route.variant === "theme") {
      return <ThemeDetail />;
    }
    if (route.variant === "profile") {
      return <ProfilePage />;
    }
    return <App />;
  };

  return (
    <Suspense fallback={null}>
      <ErrorBoundary
        key={`${route.variant}-${recoveryKey}`}
        title={t("errorBoundary.routeTitle")}
        message={t(inWebview ? "errorBoundary.retryView" : "errorBoundary.message")}
        actionLabel={t(inWebview ? "feed.retry" : "feed.reload")}
        onReset={inWebview ? () => setRecoveryKey((k) => k + 1) : undefined}
        beforeReload={inWebview ? undefined : revalidatePreloadedAssets}
      >
        {renderSurface()}
      </ErrorBoundary>
    </Suspense>
  );
}
