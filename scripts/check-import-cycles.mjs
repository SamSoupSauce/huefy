import path from "node:path";

import {
  buildImportGraph,
  findImportCycles,
  formatImportCycle,
  listSourceFiles,
} from "./importCycleGuard.mjs";

const targets = process.argv.slice(2);
const resolvedTargets =
  targets.length > 0 ? targets.map((target) => path.resolve(target)) : [path.resolve("src")];

const fileLists = await Promise.all(resolvedTargets.map((target) => listSourceFiles(target)));
const files = [...new Set(fileLists.flat())];

if (files.length === 0) {
  console.log(
    `No source files found in ${resolvedTargets
      .map((target) => path.relative(process.cwd(), target))
      .join(", ")}`,
  );
  process.exit(0);
}

const graph = await buildImportGraph(files);
const cycles = findImportCycles(graph);

if (cycles.length === 0) {
  console.log(
    `No import cycles found in ${resolvedTargets
      .map((target) => path.relative(process.cwd(), target))
      .join(", ")}`,
  );
  process.exit(0);
}

console.error("Import cycles detected:");
cycles.forEach((cycle, index) => {
  console.error(`${index + 1}. ${formatImportCycle(cycle)}`);
});
process.exit(1);
