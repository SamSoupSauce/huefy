import { spawnSync } from "node:child_process";

let cachedPythonBin = null;

const selectPythonBinary = () => {
  if (cachedPythonBin) return cachedPythonBin;
  for (const candidate of [
    "python3",
    "python",
    "python3.14",
    "python3.13",
    "python3.12",
    "python3.11",
  ]) {
    const res = spawnSync(candidate, ["-c", "import tomllib, plistlib, xml.etree.ElementTree"], {
      encoding: "utf8",
    });
    if (!res.error && res.status === 0) {
      cachedPythonBin = candidate;
      return candidate;
    }
  }
  throw new Error("Python 3.11+ with tomllib, plistlib, and xml.etree.ElementTree is required");
};

export const runPythonJson = (script, input) => {
  const py = selectPythonBinary();
  const res = spawnSync(py, ["-c", script], {
    encoding: "utf8",
    input,
    maxBuffer: 4 * 1024 * 1024,
  });
  if (res.error) {
    return { ok: false, error: res.error.message, data: null };
  }
  if (res.status !== 0) {
    return {
      ok: false,
      error: (res.stderr || res.stdout || `python exited ${res.status}`).trim(),
      data: null,
    };
  }
  try {
    return { ok: true, error: null, data: JSON.parse(res.stdout) };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to decode python JSON output: ${err instanceof Error ? err.message : String(err)}`,
      data: null,
    };
  }
};
