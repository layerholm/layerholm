// Old names as data. Each package of the English-names work writes its own files in a `legacy/` folder, so no two packages edit the same file:
//   aliases-p<N>.tsv   kind <TAB> old <TAB> new <TAB> note   (kinds: route, field, env, flag, file, mcp, wire-key, wire-path, header, command)
// App: layerholm/legacy/. Gateway: layerholm/gateway/legacy/ (the gateway reads its own folder; this file exists in shared/ and gateway/lib/).
// The `legacy/` folders are the only place where German names may stay (tools/german-all.mjs).
import fs from 'node:fs';
import path from 'node:path';

/**
 * Names of the files of one kind in a legacy folder, sorted (so the merge order is stable).
 * @param {string} dir legacy folder
 * @param {RegExp} re file name pattern
 * @returns {string[]}
 */
function filesOf(dir, re) {
  return fs.existsSync(dir) ? fs.readdirSync(dir).filter((n) => re.test(n)).sort() : [];
}

/**
 * Read all alias tables of a legacy folder.
 * @param {string} dir legacy folder
 * @returns {{ kind: string, old: string, name: string, note: string, source: string }[]}
 */
export function legacyAliases(dir) {
  return filesOf(dir, /^aliases-p\d+\.tsv$/).flatMap((file) => fs.readFileSync(path.join(dir, file), 'utf8').split(/\r?\n/).flatMap((line) => {
    if (!line.trim() || line.startsWith('#')) return [];
    const [kind, old, name, note = ''] = line.split('\t').map((p) => p.trim());
    if (!kind || !old || !name) throw new Error(`${file}: a line needs kind, old and new: ${line}`);
    return [{ kind, old, name, note, source: file }];
  }));
}

