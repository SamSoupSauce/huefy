import fs from "node:fs/promises";
import path from "node:path";

const SOURCE_EXTENSIONS = [".ts", ".tsx", ".js", ".jsx", ".mts", ".mjs"];
const IMPORT_PATTERN =
  /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

const isSourceFile = (filePath) => SOURCE_EXTENSIONS.includes(path.extname(filePath));

const resolveCandidatePaths = (basePath) => {
  const extension = path.extname(basePath);
  if (SOURCE_EXTENSIONS.includes(extension)) {
    return [basePath];
  }

  return [
    ...(extension ? [basePath] : []),
    ...SOURCE_EXTENSIONS.map((candidateExtension) => `${basePath}${candidateExtension}`),
    ...SOURCE_EXTENSIONS.map((candidateExtension) =>
      path.join(basePath, `index${candidateExtension}`),
    ),
  ];
};

const stripComments = (source) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, "$1");

const inferAliasRoot = (fromFile) => {
  let current = path.dirname(path.resolve(fromFile));
  while (true) {
    if (path.basename(current) === "src") {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve("src");
    }
    current = parent;
  }
};

const extractImportSpecifiers = (source) => {
  const cleaned = stripComments(source);
  const pattern = new RegExp(IMPORT_PATTERN.source, "g");
  const matches = [];
  let match;

  while ((match = pattern.exec(cleaned)) !== null) {
    const specifier = match[1] ?? match[2];
    if (!specifier) continue;
    if (!specifier.startsWith(".") && !specifier.startsWith("@/")) continue;
    matches.push(specifier);
  }

  return matches;
};

const resolveImportSpecifier = (fromFile, specifier, knownFiles, options = {}) => {
  const basePath = specifier.startsWith("@/")
    ? path.resolve(
        options.aliasRoot ? path.resolve(options.aliasRoot) : inferAliasRoot(fromFile),
        specifier.slice(2),
      )
    : path.resolve(path.dirname(fromFile), specifier);
  const candidates = resolveCandidatePaths(basePath);

  for (const candidate of candidates) {
    if (knownFiles.has(candidate)) {
      return candidate;
    }
  }

  return null;
};

export const listSourceFiles = async (rootDir) => {
  const files = [];

  const walk = async (currentDir) => {
    const entries = await fs.readdir(currentDir, { withFileTypes: true });
    const sortedEntries = [...entries].sort((left, right) => left.name.localeCompare(right.name));

    for (const entry of sortedEntries) {
      const nextPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        await walk(nextPath);
        continue;
      }

      if (entry.isFile() && isSourceFile(nextPath)) {
        files.push(path.resolve(nextPath));
      }
    }
  };

  await walk(path.resolve(rootDir));
  return files;
};

export const buildImportGraph = async (
  files,
  readFile = (filePath) => fs.readFile(filePath, "utf8"),
  options = {},
) => {
  const knownFiles = new Set(files.map((filePath) => path.resolve(filePath)));
  const graph = new Map();

  for (const filePath of knownFiles) {
    const source = await readFile(filePath);
    const dependencies = extractImportSpecifiers(source)
      .map((specifier) => resolveImportSpecifier(filePath, specifier, knownFiles, options))
      .filter((candidate) => candidate !== null);

    graph.set(filePath, [...new Set(dependencies)]);
  }

  return graph;
};

const buildCycleSignature = (cycle) => {
  const nodes = cycle.slice(0, -1);
  const variants = [];

  const addVariants = (candidateNodes) => {
    for (let index = 0; index < candidateNodes.length; index += 1) {
      const rotated = candidateNodes.slice(index).concat(candidateNodes.slice(0, index));
      variants.push(rotated.join("->"));
    }
  };

  addVariants(nodes);
  addVariants([...nodes].reverse());

  return variants.sort()[0] ?? "";
};

export const findImportCycles = (graph) => {
  const visited = new Set();
  const stack = [];
  const stackSet = new Set();
  const cycles = [];
  const cycleSignatures = new Set();

  const visit = (node) => {
    visited.add(node);
    stack.push(node);
    stackSet.add(node);

    for (const dependency of graph.get(node) ?? []) {
      if (!visited.has(dependency)) {
        visit(dependency);
        continue;
      }

      if (!stackSet.has(dependency)) continue;

      const cycleStart = stack.indexOf(dependency);
      const cycle = stack.slice(cycleStart).concat(dependency);
      const signature = buildCycleSignature(cycle);
      if (cycleSignatures.has(signature)) continue;
      cycleSignatures.add(signature);
      cycles.push(cycle);
    }

    stack.pop();
    stackSet.delete(node);
  };

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      visit(node);
    }
  }

  return cycles;
};

export const formatImportCycle = (cycle, cwd = process.cwd()) =>
  cycle
    .map((filePath) =>
      (path.relative(cwd, filePath) || path.basename(filePath)).split(path.sep).join("/"),
    )
    .join(" -> ");
