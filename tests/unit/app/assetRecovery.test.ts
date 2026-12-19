import { describe, expect, it } from "vitest";
import {
  failedModulePreloads,
  revalidatePreloadedAssets,
} from "../../../src/app/revalidatePreloadedAssets";

const root = new URL("https://huefy.example/huefy/assets/");
const href = (name: string) => new URL(name, root).href;

describe("public route preloads", () => {
  it("selects real HTTP failures and the empty WebKit timing, not successfully cached or pending files", () => {
    const local = [
      "App-dead.js",
      "parser-Missing.js",
      "chunk-cache.js",
      "chunk-redirect.js",
      "slow-NotYet.js",
      "style-123.css",
    ];
    expect(
      failedModulePreloads(
        local.map(href),
        [
          { name: href("App-dead.js"), responseStatus: 503, decodedBodySize: 17 },
          { name: href("parser-Missing.js"), decodedBodySize: 0 },
          { name: href("chunk-cache.js"), responseStatus: 0, decodedBodySize: 231 },
          { name: href("chunk-redirect.js"), decodedBodySize: 0 },
          { name: href("chunk-redirect.js"), responseStatus: 200, decodedBodySize: 7 },
          { name: href("previous-route.js"), responseStatus: 404, decodedBodySize: 0 },
          { name: href("style-123.css"), responseStatus: 404, decodedBodySize: 0 },
        ],
        root,
      ),
    ).toEqual([href("App-dead.js"), href("parser-Missing.js")]);
  });

  it("limits retry to the route's actual local asset list and prioritizes measured HTTP statuses", () => {
    const observed = Array.from({ length: 10 }, (_, i) => href(`App-${i}.js`));
    const unrelated = [
      "https://static.example/huefy/assets/App-one.js",
      "https://huefy.example/other/assets/App-two.js",
      href("child/Editor-three.js"),
      href("Accent-four.js?version=other"),
    ];
    const timings = [...observed, ...unrelated].map((name, i) => ({
      name,
      decodedBodySize: 0,
      ...(i < 9 ? {} : { responseStatus: 404 }),
    }));
    expect(failedModulePreloads([...unrelated, ...observed, observed[0]], timings, root)).toEqual([
      observed[9],
      ...observed.slice(0, 7),
    ]);
  });

  it("doesn't issue a preload retry for a normal render error", async () => {
    await expect(revalidatePreloadedAssets(new Error("render failed"))).resolves.toBeUndefined();
  });
});
