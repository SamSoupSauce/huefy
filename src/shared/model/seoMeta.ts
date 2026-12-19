import type { Locale } from "./i18n/types";

export const DEFAULT_SITE_URL = "https://huefy.tech";

export type SeoSurface = "landing" | "studio";

export type SeoPageCopy = {
  title: string;
  description: string;
};

export type SeoOgCopy = {
  badge: string;
  headline: string;
  subline: string;
};

export type SeoNoscriptCopy = {
  themesLinkLabel: string;
  studioLinkLabel: string;
};

export type SeoLocaleConfig = {
  locale: Locale;
  slug: string;
  hreflang: string;
  ogLocale: string;
  ogImage: string;
  landing: SeoPageCopy;
  studio: SeoPageCopy;
  ogCard: SeoOgCopy;
  noscript: SeoNoscriptCopy;
};

export const SEO_LOCALES = [
  {
    locale: "en",
    slug: "en",
    hreflang: "en",
    ogLocale: "en_US",
    ogImage: "/og/en.png",
    landing: {
      title: "Huefy — OKLCH Themes: VS Code, JetBrains & Terminals",
      description:
        "Pick one OKLCH hue to build a balanced 14-color coding theme. Export directly to VS Code, JetBrains, Ghostty, Alacritty, Kitty, iTerm2, and Windows Terminal.",
    },
    studio: {
      title: "Huefy Studio — Interactive OKLCH Color Workbench",
      description:
        "Tune contrast, mood, and 14 semantic syntax tokens in an interactive OKLCH workbench with live VS Code and terminal previews.",
    },
    ogCard: {
      badge: "OKLCH Theme Workbench",
      headline: "One OKLCH hue.\n14 balanced syntax colors.",
      subline: "Craft and export dark & light coding themes.",
    },
    noscript: {
      themesLinkLabel: "Browse community themes",
      studioLinkLabel: "Open Huefy Studio",
    },
  },
  {
    locale: "zh-CN",
    slug: "zh-cn",
    hreflang: "zh-CN",
    ogLocale: "zh_CN",
    ogImage: "/og/zh-cn.png",
    landing: {
      title: "Huefy — 适用于 VS Code、JetBrains 与终端的 OKLCH 主题生成器",
      description:
        "选定一个 OKLCH 色相，即可生成协调的 14 色代码主题，一键导出到 VS Code、JetBrains、Ghostty、Alacritty、Kitty、iTerm2 和 Windows Terminal。",
    },
    studio: {
      title: "Huefy Studio — 交互式 OKLCH 配色工作台",
      description:
        "在交互式 OKLCH 工作台中实时微调对比度、氛围与 14 个语法色位，即时预览 VS Code 与终端效果。",
    },
    ogCard: {
      badge: "OKLCH 主题工作台",
      headline: "一个 OKLCH 色相，\n生成 14 色协调代码主题",
      subline: "实时微调对比度与氛围，直接导出编辑器与终端配色。",
    },
    noscript: {
      themesLinkLabel: "浏览社区主题",
      studioLinkLabel: "打开 Huefy Studio",
    },
  },
  {
    locale: "es",
    slug: "es",
    hreflang: "es",
    ogLocale: "es_ES",
    ogImage: "/og/es.png",
    landing: {
      title: "Huefy — Generador de temas OKLCH para VS Code, JetBrains y terminales",
      description:
        "Elige un tono OKLCH y genera un tema de código equilibrado de 14 colores. Exporta a VS Code, JetBrains, Ghostty, Alacritty, Kitty, iTerm2 y Windows Terminal.",
    },
    studio: {
      title: "Huefy Studio — Mesa de color OKLCH interactiva",
      description:
        "Ajusta contraste, ambiente y 14 tokens de sintaxis en tiempo real con vista previa para VS Code y terminal.",
    },
    ogCard: {
      badge: "Mesa de color OKLCH",
      headline: "Un tono OKLCH.\n14 colores equilibrados.",
      subline: "Diseña y exporta temas para tu editor y terminal.",
    },
    noscript: {
      themesLinkLabel: "Explorar temas de la comunidad",
      studioLinkLabel: "Abrir Huefy Studio",
    },
  },
  {
    locale: "pt-BR",
    slug: "pt-br",
    hreflang: "pt-BR",
    ogLocale: "pt_BR",
    ogImage: "/og/pt-br.png",
    landing: {
      title: "Huefy — Gerador de temas OKLCH para VS Code, JetBrains e terminais",
      description:
        "Escolha um matiz OKLCH para criar um tema de código equilibrado com 14 cores. Exporte para VS Code, JetBrains, Ghostty, Alacritty, Kitty, iTerm2 e Windows Terminal.",
    },
    studio: {
      title: "Huefy Studio — Bancada interativa de cores OKLCH",
      description:
        "Ajuste contraste, atmosfera e 14 tokens de sintaxe em uma bancada OKLCH interativa com prévia ao vivo de VS Code e terminal.",
    },
    ogCard: {
      badge: "Bancada de temas OKLCH",
      headline: "Um matiz OKLCH.\n14 cores equilibradas.",
      subline: "Crie e exporte temas para editor e terminal.",
    },
    noscript: {
      themesLinkLabel: "Explorar temas da comunidade",
      studioLinkLabel: "Abrir Huefy Studio",
    },
  },
  {
    locale: "ja",
    slug: "ja",
    hreflang: "ja",
    ogLocale: "ja_JP",
    ogImage: "/og/ja.png",
    landing: {
      title: "Huefy — VS Code・JetBrains・ターミナル向け OKLCH テーマジェネレーター",
      description:
        "ひとつの OKLCH 色相から調和のとれた 14 色のコーディングテーマを生成。VS Code、JetBrains、Ghostty、Alacritty、Kitty、iTerm2、Windows Terminal にそのまま書き出せます。",
    },
    studio: {
      title: "Huefy Studio — 対話型 OKLCH カラーワークベンチ",
      description:
        "コントラストや雰囲気、14 色の構文トークンを対話的に微調整し、VS Code とターミナルの配色をリアルタイムにプレビューできます。",
    },
    ogCard: {
      badge: "OKLCH テーマワークベンチ",
      headline: "ひとつの OKLCH 色相から、\n調和する 14 色テーマへ。",
      subline: "エディターとターミナルの配色をその場で調整して書き出し。",
    },
    noscript: {
      themesLinkLabel: "コミュニティテーマを見る",
      studioLinkLabel: "Huefy Studio を開く",
    },
  },
  {
    locale: "ko",
    slug: "ko",
    hreflang: "ko",
    ogLocale: "ko_KR",
    ogImage: "/og/ko.png",
    landing: {
      title: "Huefy — VS Code·JetBrains·터미널용 OKLCH 코딩 테마 생성기",
      description:
        "OKLCH 색상 하나로 균형 잡힌 14색 코딩 테마를 만듭니다. VS Code, JetBrains, Ghostty, Alacritty, Kitty, iTerm2, Windows Terminal 형식으로 바로 내보내세요.",
    },
    studio: {
      title: "Huefy Studio — 인터랙티브 OKLCH 컬러 워크벤치",
      description:
        "실시간 VS Code·터미널 미리보기를 보며 대비, 분위기, 14개 문법 토큰 색상을 정교하게 다듬는 OKLCH 컬러 워크벤치.",
    },
    ogCard: {
      badge: "OKLCH 테마 워크벤치",
      headline: "OKLCH 색상 하나로,\n균형 잡힌 14색 코딩 테마",
      subline: "에디터와 터미널 배색을 실시간으로 다듬고 바로 내보내세요.",
    },
    noscript: {
      themesLinkLabel: "커뮤니티 테마 둘러보기",
      studioLinkLabel: "Huefy Studio 열기",
    },
  },
] as const satisfies readonly SeoLocaleConfig[];

export const LOCALE_URL_SLUGS = {
  en: "en",
  "zh-CN": "zh-cn",
  es: "es",
  "pt-BR": "pt-br",
  ja: "ja",
  ko: "ko",
} as const satisfies Record<Locale, string>;

const SEO_LOCALE_BY_CODE = new Map<Locale, SeoLocaleConfig>(
  SEO_LOCALES.map((entry) => [entry.locale, entry]),
);

const LOCALE_BY_SLUG = new Map<string, Locale>(
  SEO_LOCALES.map((entry) => [entry.slug.toLowerCase(), entry.locale]),
);

const normalizeBasePrefix = (rawBase?: string): string => {
  const trimmed = rawBase?.trim() ?? "";
  if (!trimmed || trimmed === "/" || trimmed === "./" || trimmed === ".") {
    return "";
  }
  const withLeading = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  return withLeading.replace(/\/+$/, "");
};

const getRuntimeBasePrefix = (): string => {
  const metaEnv = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;
  return normalizeBasePrefix(metaEnv?.BASE_URL);
};

const stripPrefix = (pathname: string, basePrefix: string): string => {
  if (!basePrefix) return pathname;
  if (pathname === basePrefix) return "/";
  if (pathname.startsWith(`${basePrefix}/`)) {
    return pathname.slice(basePrefix.length) || "/";
  }
  return pathname;
};

const safeDecode = (segment: string): string | null => {
  try {
    return decodeURIComponent(segment.trim());
  } catch {
    return null;
  }
};

export const localeToUrlSlug = (locale: Locale): string => LOCALE_URL_SLUGS[locale];

export const parseLocaleSlug = (segment: string | null | undefined): Locale | null => {
  if (!segment) return null;
  return LOCALE_BY_SLUG.get(segment.trim().toLowerCase()) ?? null;
};

export const parseLocalePrefixFromPathname = (
  pathname: string,
  basePrefix = getRuntimeBasePrefix(),
): Locale | null => {
  const relative = stripPrefix(pathname || "/", normalizeBasePrefix(basePrefix));
  const firstRaw = relative
    .split("/")
    .map((segment) => segment.trim())
    .find(Boolean);
  if (!firstRaw) return null;
  const decoded = safeDecode(firstRaw);
  return parseLocaleSlug(decoded);
};

export const getSeoLocaleMeta = (locale: Locale): SeoLocaleConfig =>
  SEO_LOCALE_BY_CODE.get(locale) ?? SEO_LOCALES[0];

export const normalizeSiteUrl = (siteUrl = DEFAULT_SITE_URL): string => {
  const url = new URL(siteUrl);
  url.search = "";
  url.hash = "";
  return url.toString().replace(/\/+$/, "");
};

export const buildLocalizedCanonicalUrl = (
  siteUrl: string,
  locale: Locale,
  surface: SeoSurface = "landing",
): string => {
  const base = normalizeSiteUrl(siteUrl);
  const slug = localeToUrlSlug(locale);
  return surface === "studio" ? `${base}/${slug}/studio` : `${base}/${slug}`;
};

export const buildHreflangAlternates = (
  siteUrl: string,
  surface: SeoSurface = "landing",
): Array<{ hreflang: string; href: string }> => {
  const base = normalizeSiteUrl(siteUrl);
  const xDefaultHref = surface === "studio" ? `${base}/studio` : `${base}/`;
  return [
    { hreflang: "x-default", href: xDefaultHref },
    ...SEO_LOCALES.map((entry) => ({
      hreflang: entry.hreflang,
      href: surface === "studio" ? `${base}/${entry.slug}/studio` : `${base}/${entry.slug}`,
    })),
  ];
};

export type SoftwareApplicationJsonLd = {
  "@context": "https://schema.org";
  "@type": "SoftwareApplication";
  name: string;
  applicationCategory: "DeveloperApplication";
  operatingSystem: string;
  description: string;
  url: string;
  image: string;
  inLanguage: string;
  license: string;
  offers: {
    "@type": "Offer";
    price: string;
    priceCurrency: string;
  };
};

export const buildSoftwareApplicationJsonLd = (
  siteUrl: string,
  locale: Locale,
  options?: { surface?: SeoSurface; canonicalUrl?: string },
): SoftwareApplicationJsonLd => {
  const base = normalizeSiteUrl(siteUrl);
  const meta = getSeoLocaleMeta(locale);
  const surface = options?.surface ?? "landing";
  const copy = surface === "studio" ? meta.studio : meta.landing;
  const url = options?.canonicalUrl ?? buildLocalizedCanonicalUrl(base, locale, surface);

  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: surface === "studio" ? "Huefy Studio" : "Huefy",
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web, macOS, Windows, Linux",
    description: copy.description,
    url,
    image: `${base}${meta.ogImage}`,
    inLanguage: meta.hreflang,
    license: "https://opensource.org/licenses/MIT",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
  };
};
