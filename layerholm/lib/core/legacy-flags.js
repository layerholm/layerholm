// Old German switches of command-line tools under lib/ (R32 E1c-b: names-rollback.js '--pruefen', '--ja', '--vorige'). The old name keeps working:
// legacyFlagsTranslate returns the arguments with the new names, tells the user once per name and notes the use in <data folder>/legacy-names.tsv
// (time, old name, new name), the file that the status page lists under 'Alte Namen' (lib/core/legacy-use.js, legacyScriptsRead).
// A caller that only has older tools to talk to sends the old names itself; see names_tool in install.sh and Invoke-Tool in rollback-windows.ps1.
import fs from 'node:fs';
import path from 'node:path';

/** The scripts keep the last 50 notes; so does this module. */
const MAX_NOTES = 50;

/**
 * Note one use of an old name in <data folder>/legacy-names.tsv (best effort: a folder that cannot be written is ignored).
 * @param {string} dataDir data folder of the app
 * @param {string} old old name
 * @param {string} now new name
 * @param {() => Date} [clock] clock for tests
 * @returns {void}
 */
export function legacyNameNote(dataDir, old, now, clock = () => new Date()) {
  try {
    if (!dataDir || !fs.statSync(dataDir).isDirectory()) return;
    const file = path.join(dataDir, 'legacy-names.tsv');
    const lines = (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '').split('\n').filter(Boolean);
    lines.push([clock().toISOString().replace(/\.\d+Z$/, 'Z'), old, now].join('\t'));
    fs.writeFileSync(file, `${lines.slice(-MAX_NOTES).join('\n')}\n`);
  } catch { /* the note is a convenience, never a reason to stop the tool */ }
}

/**
 * Replace old switches by the new ones.
 * @param {string[]} args arguments without node and script
 * @param {Record<string, string>} table old switch to new switch
 * @param {{ dataDir?: string, say?: (line: string) => void }} [opt] data folder for the note, output for the hint (default: console.log)
 * @returns {string[]} arguments with the new names; order and all other arguments stay
 */
export function legacyFlagsTranslate(args, table, opt = {}) {
  const say = opt.say ?? ((/** @type {string} */ line) => console.log(line));
  const told = new Set();
  return args.map((arg) => {
    if (!Object.hasOwn(table, arg)) return arg;
    const now = table[arg];
    if (!told.has(arg)) {
      told.add(arg);
      say(`Hinweis: ${arg} ist veraltet, bitte ${now} verwenden (der alte Name gilt vorerst weiter).`);
      if (opt.dataDir) legacyNameNote(opt.dataDir, arg, now);
    }
    return now;
  });
}
