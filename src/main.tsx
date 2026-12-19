import { scheduleSentryInitialization } from "@/instrument";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/geist-sans/400.css";
import "@fontsource/geist-sans/500.css";
import "@fontsource/geist-sans/600.css";
import "@fontsource/geist-mono/400.css";
import "@fontsource/geist-mono/500.css";
import "@fontsource/geist-mono/600.css";
import "./index.css";
import { LandingRoot } from "@/app/LandingRoot";
import { ServerStateProvider } from "@/product/serverStateQueries";
import { applyDocumentLocale, loadDisplayLocale } from "@/shared/infra/storage";
import { consumeAuthRedirect } from "@/shared/infra/supabaseAuth";
import { isGithubAuthEnabled } from "@/shared/infra/supabaseConfig";

const boot = async () => {
  // Exchange PKCE callback only when GitHub OAuth is enabled (disabled by default in v1).
  if (isGithubAuthEnabled()) {
    await consumeAuthRedirect();
  }
  applyDocumentLocale(loadDisplayLocale());

  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <ServerStateProvider>
        <LandingRoot />
      </ServerStateProvider>
    </StrictMode>,
  );
  scheduleSentryInitialization();
};

void boot();
