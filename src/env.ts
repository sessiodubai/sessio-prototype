import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Minimal .env loader (no dependency). Reads KEY=VALUE lines from the project
 * root .env when the variable is not already set in the environment.
 */
export function loadEnv(): void {
  const candidates = [join(process.cwd(), '.env'), join(__dirname, '..', '.env')];
  const path = candidates.find((p) => existsSync(p));
  if (!path) return;
  const text = readFileSync(path, 'utf8');
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (key && value && !process.env[key]) process.env[key] = value;
  }
}
