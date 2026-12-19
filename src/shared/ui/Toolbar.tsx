import { type MouseEvent, type ReactNode } from "react";
import { LOCALE_OPTIONS, type Locale, type MessageKey } from "@/shared/model/i18n";
import { SelectField } from "@/shared/ui/SelectField";
import { cn } from "@/shared/ui/cn";
import styles from "./Toolbar.module.css";

const ROUTE_CHANGE_EVENT = "huefy:route-change";
const ROOT_HREF = "/";
const STUDIO_HREF = "/studio";
const FEED_HREF = "/themes";
const DEFAULT_BROWSER_ROUTES = { home: ROOT_HREF, feed: FEED_HREF, studio: STUDIO_HREF };

type ToolbarProps = {
  currentView?: "studio" | "feed";
  locale?: Locale;
  onSetLocale?: (locale: Locale) => void;
  browserRoutes?: typeof DEFAULT_BROWSER_ROUTES;
  leftExtra?: ReactNode;
  rightExtra?: ReactNode;
  t: (key: MessageKey, params?: Record<string, string | number>) => string;
};

const navigateInApp = (event: MouseEvent<HTMLAnchorElement>, href: string) => {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.altKey ||
    event.ctrlKey ||
    event.shiftKey ||
    typeof window === "undefined"
  ) {
    return;
  }

  event.preventDefault();
  const next = new URL(href, window.location.href);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const target = `${next.pathname}${next.search}${next.hash}`;
  if (current !== target) {
    window.history.pushState(null, "", target);
    window.dispatchEvent(new Event(ROUTE_CHANGE_EVENT));
  }
  window.scrollTo({ top: 0, behavior: "auto" });
};

export function Toolbar({
  currentView = "studio",
  browserRoutes = DEFAULT_BROWSER_ROUTES,
  leftExtra,
  rightExtra,
  locale,
  onSetLocale,
  t,
}: ToolbarProps) {
  const brandHref = browserRoutes.studio;

  return (
    <header className={styles.hero}>
      <div className={styles["brand-group"]}>
        <a
          className={styles.brand}
          href={brandHref}
          onClick={(event) => navigateInApp(event, brandHref)}
        >
          <span>Huefy</span>
        </a>
        <nav className={styles.nav} aria-label={t("toolbar.navAria")}>
          <a
            className={cn(styles["nav-link"], currentView === "feed" && styles["nav-link-active"])}
            href={browserRoutes.feed}
            aria-current={currentView === "feed" ? "page" : undefined}
            onClick={(event) => navigateInApp(event, browserRoutes.feed)}
          >
            {t("toolbar.feed")}
          </a>
        </nav>
        {leftExtra ? (
          <>
            <span className={styles["header-divider"]} aria-hidden="true" />
            <div className={styles["left-extra"]}>{leftExtra}</div>
          </>
        ) : null}
      </div>
      <div className={styles["hero-actions"]}>
        {locale && onSetLocale ? (
          <span className={styles.locale} title={t("language.label")}>
            <svg
              aria-hidden="true"
              width="17"
              height="17"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.4"
            >
              <circle cx="10" cy="10" r="7.5" />
              <ellipse cx="10" cy="10" rx="3.1" ry="7.5" />
              <path d="M3 7.2h14M3 12.8h14" />
            </svg>
            <SelectField
              label={t("language.label")}
              hideLabel
              className={styles.localeField}
              value={locale}
              onChange={(event) => {
                const option = LOCALE_OPTIONS.find(
                  ({ value }) => value === event.currentTarget.value,
                );
                if (option) onSetLocale(option.value);
              }}
            >
              {LOCALE_OPTIONS.map(({ label, value }) => (
                <option key={value} value={value} lang={value}>
                  {label}
                </option>
              ))}
            </SelectField>
          </span>
        ) : null}
        {rightExtra ? <div className={styles["right-extra"]}>{rightExtra}</div> : null}
      </div>
    </header>
  );
}
