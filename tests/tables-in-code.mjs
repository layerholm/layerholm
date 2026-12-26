// The tables the code of the app creates, for the tests that must know every one of them.
import fs from 'node:fs';

/** Tables the code creates (some only when a feature is first used). @returns {string[]} */
export function tablesInCode() {
  const root = new URL('../layerholm/lib/', import.meta.url);
  const files = fs.readdirSync(root, { recursive: true }).map(String).filter((f) => f.endsWith('.js') && !f.includes('legacy'));
  return files.flatMap((f) => [...fs.readFileSync(new URL(f.replace(/\\/g, '/'), root), 'utf8').matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1]));
}
