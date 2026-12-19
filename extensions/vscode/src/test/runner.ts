import Mocha from "mocha";
import { readdir } from "node:fs/promises";
import path from "node:path";

export async function runSuite(directory: "suite" | "isolatedSuite"): Promise<void> {
  const mocha = new Mocha({ ui: "tdd", color: true, timeout: 60_000, failZero: true });
  const root = path.join(__dirname, directory);
  const files = (await readdir(root, { recursive: true }))
    .filter((file) => file.endsWith(".test.js"))
    .sort();

  console.log("[runner]", directory, process.env.HUEFY_ISOLATED_PHASE ?? "", files);
  for (const file of files) mocha.addFile(path.join(root, file));

  return new Promise((resolve, reject) => {
    mocha
      .run((failures) => {
        if (failures) reject(new Error(`${failures} ${directory} tests failed`));
        else resolve();
      })
      .on("fail", (test, err) => {
        console.error("[runner] test failed:", test.title, err.message);
      });
  });
}

export function run() {
  return runSuite("suite");
}
