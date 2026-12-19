import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";

export const loadLocalEnv = ({ cwd = process.cwd(), files = [".env.local", ".env"] } = {}) => {
  const loaded = [];

  for (const file of files) {
    const filePath = `${cwd}/${file}`;
    if (!existsSync(filePath)) continue;

    const values = parseEnv(readFileSync(filePath, "utf8"));
    for (const [key, value] of Object.entries(values)) {
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
    loaded.push(file);
  }

  return loaded;
};
