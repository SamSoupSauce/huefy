import { readFile, readdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { parseSync } from "vite";

const statusTypes = [404, 503] as const;
const assets = {
  builder: /^BuilderPanel-[\w-]+\.js$/,
  preview: /^EditorPreview-[\w-]+\.js$/,
  route: /^App-[\w-]+\.js$/,
  style: /^App-[\w-]+\.css$/,
};

const recipe = {
  schema: 1,
  name: "Recovery fixture",
  hue: 235,
  appearance: "dark",
  mood: "safe",
  seed: 2562042279,
  overrides: { keyword: "#81c1e6", background: "#121418" },
};
const directRoute = `/studio?recipe=${encodeURIComponent(Buffer.from(JSON.stringify(recipe)).toString("base64"))}#preview`;

// Chunk names can change when Vite regroups shared modules. Exercise a real
// static dependency of the lazy Studio route, never the initial entry itself.
async function routeDependency(dist: string, files: Set<string>, entry?: string) {
  const route = [...files].find((name) => assets.route.test(name));
  if (!route) return;
  const source = await readFile(path.join(dist, "assets", route), "utf8");
  const { staticImports } = parseSync(route, source).module;
  for (const { moduleRequest } of staticImports) {
    const name = moduleRequest.value.replace(/^\.\//, "");
    if (name !== entry && name.endsWith(".js") && files.has(name)) return name;
  }
}

async function serveBuiltApp(
  chunk: keyof typeof assets | "entry" | "dependency",
  fault: number,
  releaseAfter = 1,
  holdRevalidate = false,
) {
  const dist = process.env.HUEFY_QA_DIST || "dist";
  const html = await readFile(path.join(dist, "index.html"), "utf8");
  const entry = html.match(/<script\b[^>]+src="\/assets\/([^"]+\.js)"/)?.[1];
  const byName = new Set(await readdir(path.join(dist, "assets")));
  const target =
    chunk === "entry"
      ? entry
      : chunk === "dependency"
        ? await routeDependency(dist, byName, entry)
        : [...byName].find((name) => assets[chunk].test(name));
  if (chunk === "entry" && [...byName].some((name) => /^culori-[\w-]+\.js$/.test(name))) {
    throw new Error(
      "The public entry should embed the blocking color runtime, not need a separate Culori request.",
    );
  }
  if (!target)
    throw new Error(`Missing ${chunk} in built bundle. Build with the public root base first.`);

  const attempts: number[] = [];
  let documents = 0;
  const revalidated: string[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url || "/", "http://127.0.0.1/");
    const filename = url.pathname.startsWith("/assets/") ? url.pathname.slice(8) : "";
    response.setHeader("Cache-Control", "no-store");
    if (url.pathname === "/studio") {
      documents++;
      response.setHeader("Content-Type", "text/html; charset=utf-8");
      response.end(html);
    } else if (byName.has(filename)) {
      if (
        request.headers["sec-fetch-dest"] === "empty" &&
        request.headers["cache-control"] === "no-cache"
      ) {
        revalidated.push(filename === target ? chunk : filename);
        if (holdRevalidate) return;
      }
      const fail = filename === target && attempts.length < releaseAfter;
      if (filename === target) attempts.push(fail ? fault : 200);
      if (fail) {
        void new Promise((resolve) => setTimeout(resolve, 120)).then(() => {
          response
            .writeHead(fault, { "Content-Type": "text/plain" })
            .end("Temporarily unavailable");
        });
      } else {
        const type = filename.endsWith(".js")
          ? "application/javascript"
          : filename.endsWith(".css")
            ? "text/css"
            : filename.endsWith(".woff2")
              ? "font/woff2"
              : "application/octet-stream";
        void readFile(path.join(dist, "assets", filename)).then(
          (data) => response.writeHead(200, { "Content-Type": type }).end(data),
          () => response.writeHead(404).end(),
        );
      }
    } else response.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    attempts,
    revalidated,
    requests: () => documents,
    url: base + directRoute,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      }),
  };
}

const failure = (page: Page) =>
  page.getByRole("heading", { name: "Huefy encountered an unexpected error" });
async function inspectRecipe(page: Page, url: string) {
  const apply = page.locator('a[href^="vscode:"]').first();
  await expect
    .poll(async () => {
      const href = await apply.getAttribute("href");
      const encoded = href && new URL(href).searchParams.get("r");
      return encoded ? JSON.parse(Buffer.from(encoded, "base64").toString("utf8")) : null;
    })
    .toMatchObject({ seed: recipe.seed, overrides: recipe.overrides });
  await expect(page).toHaveURL(url);
}

for (const fault of statusTypes) {
  for (const chunk of ["route", "dependency", "entry", "style", "builder", "preview"] as const) {
    const asset = chunk === "entry" ? "public entry with its color runtime" : `${chunk} asset`;
    test(`a real HTTP ${fault} loading the ${asset} recovers on one reload`, async ({ page }) => {
      const app = await serveBuiltApp(chunk, fault);
      try {
        await page.goto(app.url);
        await expect.poll(() => app.attempts[0]).toBe(fault);
        if (chunk === "entry") {
          await expect(
            page.getByText("If this stays on screen, reload the page to try again."),
          ).toBeVisible();
          await page.reload();
        } else {
          const nested = chunk === "builder" || chunk === "preview";
          await expect(
            nested ? page.getByRole("heading", { name: "Something went wrong" }) : failure(page),
          ).toBeVisible();
          await Promise.all([
            page.waitForEvent("framenavigated", {
              predicate: (frame) => frame === page.mainFrame(),
            }),
            page.getByRole("button", { name: nested ? "Reload app" : "Reload" }).click(),
          ]);
        }
        await inspectRecipe(page, app.url);
        await expect(page.locator(".huefy-bootstrap")).toHaveCount(0);
        await expect(failure(page)).toHaveCount(0);
        await expect(page.getByRole("heading", { name: "Something went wrong" })).toHaveCount(0);
        expect(app.requests()).toBe(2);
        expect(app.attempts.slice(0, 2)).toEqual([fault, 200]);
        expect(app.revalidated).toEqual(
          ["route", "dependency", "builder", "preview"].includes(chunk) ? [chunk] : [],
        );
      } finally {
        await app.close();
      }
    });
  }
}

test("a persistent route outage requires a deliberate reload and does not erase the incoming recipe", async ({
  page,
}) => {
  const app = await serveBuiltApp("route", 503, Number.POSITIVE_INFINITY);
  try {
    await page.goto(app.url);
    await expect(failure(page)).toBeVisible();
    expect(app.requests()).toBe(1);
    await Promise.all([
      page.waitForEvent("framenavigated", { predicate: (frame) => frame === page.mainFrame() }),
      page.getByRole("button", { name: "Reload" }).click(),
    ]);
    await expect(failure(page)).toBeVisible();
    await expect(page).toHaveURL(app.url);
    expect(app.requests()).toBe(2);
    expect(app.revalidated).toEqual(["route"]);
    expect(app.attempts).toEqual([503, 503, 503]);
  } finally {
    await app.close();
  }
});

test("Retry times out a stalled repair and navigates to the recovered app exactly once", async ({
  page,
}) => {
  const app = await serveBuiltApp("route", 503, 1, true);
  try {
    await page.goto(app.url);
    await expect(failure(page)).toBeVisible();
    await Promise.all([
      page.waitForEvent("framenavigated", { predicate: (frame) => frame === page.mainFrame() }),
      page.getByRole("button", { name: "Reload" }).click(),
    ]);
    await inspectRecipe(page, app.url);
    expect(app.revalidated).toEqual(["route"]);
    expect(app.requests()).toBe(2);
    expect(app.attempts.slice(0, 2)).toEqual([503, 200]);
  } finally {
    await app.close();
  }
});

test("Back within the same route cancels navigation from an already pending Reload", async ({
  page,
}) => {
  const app = await serveBuiltApp("route", 503, 1, true);
  try {
    await page.goto(app.url);
    await expect(failure(page)).toBeVisible();
    await page.evaluate(() => history.pushState(null, "", "#changed-panel"));
    const reload = page.getByRole("button", { name: "Reload" });
    await reload.click();
    await expect.poll(() => app.revalidated).toEqual(["route"]);
    await page.goBack({ waitUntil: "commit" });
    await expect(reload).toBeEnabled();
    await expect(page).toHaveURL(app.url);
    expect(app.attempts).toEqual([503]);
    expect(app.requests()).toBe(1);
  } finally {
    await app.close();
  }
});
