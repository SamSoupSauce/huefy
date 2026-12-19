import fs from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const sourceDir = path.join(REPO_ROOT, "dist");
const targetDir = path.join(REPO_ROOT, "extensions", "vscode", "dist");
const viteEntry = path.join(REPO_ROOT, "node_modules", "vite", "bin", "vite.js");
const noticesEntry = path.join(REPO_ROOT, "scripts", "generate-third-party-notices.mjs");

const ensureBuildExists = async () => {
  try {
    await fs.access(path.join(sourceDir, "index.html"));
  } catch {
    throw new Error("Root dist build not found. Run `npm run build` first.");
  }
};

const verifyThirdPartyNotices = () =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [noticesEntry, "--check"], {
      cwd: REPO_ROOT,
      stdio: "inherit",
    });

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(
        new Error(
          `Third-party license notices check failed with exit code ${code}. Run \`node ./scripts/generate-third-party-notices.mjs\`.`,
        ),
      );
    });
  });

export const getExtensionWebviewBuildSpec = (repoRoot = REPO_ROOT) => ({
  command: process.execPath,
  args: [
    path.join(repoRoot, "node_modules", "vite", "bin", "vite.js"),
    "build",
    "--outDir",
    path.join(repoRoot, "extensions", "vscode", "dist"),
    "--emptyOutDir",
  ],
  env: {
    HUEFY_VITE_BASE: "./",
    HUEFY_EXTENSION_WEBVIEW: "1",
    VITE_SUPABASE_URL: "",
    VITE_SUPABASE_ANON_KEY: "",
  },
});

const buildExtensionWebviewDist = () =>
  new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [viteEntry, "build", "--outDir", targetDir, "--emptyOutDir"],
      {
        cwd: REPO_ROOT,
        env: {
          ...process.env,
          HUEFY_VITE_BASE: "./",
          HUEFY_EXTENSION_WEBVIEW: "1",
          VITE_SUPABASE_URL: "",
          VITE_SUPABASE_ANON_KEY: "",
        },
        stdio: "inherit",
      },
    );

    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`Extension webview build failed with exit code ${code}`));
    });
  });

const main = async () => {
  await ensureBuildExists();
  await verifyThirdPartyNotices();
  await fs.rm(targetDir, { recursive: true, force: true });
  await buildExtensionWebviewDist();
  console.log(`built:${targetDir}`);
};

const isDirectEntry =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectEntry) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
