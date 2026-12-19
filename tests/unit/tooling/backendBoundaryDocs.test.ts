import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("backend setup", () => {
  const guide = readFileSync("docs/ARCHITECTURE.md", "utf8");

  const envExample = readFileSync(".env.example", "utf8");

  it("keeps .env.example focused on public/self-host configuration", () => {
    expect(envExample).toContain("HUEFY_SITE_URL=");
    expect(envExample).not.toContain("HUEFY_SUPABASE_AUTH_JWT");
    expect(envExample).not.toContain("HUEFY_SUPABASE_ACCESS_TOKEN");
    expect(envExample).not.toContain("SENTRY_AUTH_TOKEN");
  });

  it("uses the local Supabase settings from .env.example", () => {
    const setup = guide.split("### Run locally")[1] ?? "";
    for (const key of [
      "VITE_SUPABASE_URL",
      "VITE_SUPABASE_ANON_KEY",
      "SUPABASE_URL",
      "SUPABASE_SERVICE_ROLE_KEY",
      "HUEFY_IP_SALT",
      "HUEFY_LIKE_IP_SALT",
    ]) {
      expect(setup).toContain(`\`${key}\``);
      expect(envExample).toMatch(new RegExp(`^${key}=`, "m"));
    }
  });

  it("documents the public GET routes", () => {
    for (const file of readdirSync("api").filter((name) => name.endsWith(".ts"))) {
      const source = readFileSync(`api/${file}`, "utf8");
      if (source.includes('"Allow", "GET, HEAD"')) {
        expect(guide).toContain(`\`/api/${file.slice(0, -3)}\``);
      }
    }
  });
});
