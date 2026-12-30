// Feature "license_hint": when the model behind a print, project or product names a license that rules out or limits selling, the app says so.
// Only the field models.license counts; a license the app does not know is shown word for word. Nothing is blocked, no legal advice.
//   GET license-hints?file=&project=&print=&product= → { hints: [{ model, license, kind, text }] }
// Models are found by their own id or by the exact file name without its extension.
/** A Creative Commons short name as a whole: BY, BY-SA, BY-NC-ND, CC BY 4.0 … */
const CC_NAME = /^(?:creative commons[\s-]*)?(?:cc[\s-]*)?by(?:[\s-]*(nc))?(?:[\s-]*(sa|nd))?(?:[\s-]*\d(?:\.\d)?)?$/i;
const FREE_NAME = /^(?:cc[\s-]*(?:0|zero)|public domain|gemeinfrei)(?:[\s-]*\d(?:\.\d)?)?$/i;

/** The sentence for each kind of license; "who" is the named designer.
 * @type {Record<'noSale'|'unchanged'|'named'|'shareAlike'|'unknown', (who: string) => string>} */
const TEXTS = {
  noSale: () => 'Sie schließt den Verkauf aus.',
  unchanged: (who) => `Verkaufen darfst du nur unveränderte Stücke, und du nennst ${who}.`,
  named: (who) => `Verkaufen darfst du, wenn du ${who} nennst.`,
  shareAlike: (who) => `Verkaufen darfst du, wenn du ${who} nennst. Änderungen gibst du unter derselben Lizenz weiter.`,
  unknown: () => 'Die App kennt diese Lizenz nicht. Prüf, ob du verkaufen darfst.',
};

/** What a license text means for selling; null = nothing to say. @param {string} license @returns {keyof typeof TEXTS|null} */
export function licenseKind(license) {
  const text = license.trim();
  if (!text || FREE_NAME.test(text)) return null;
  const cc = CC_NAME.exec(text);
  if (!cc) return 'unknown';
  if (cc[1]) return 'noSale';
  const rest = (cc[2] || '').toLowerCase();
  if (rest === 'nd') return 'unchanged';
  return rest === 'sa' ? 'shareAlike' : 'named';
}

/** A file name without folder and print extension, for the comparison. @param {unknown} file @returns {string} */
const baseName = (file) => String(file || '').replace(/^.*[\\/]/, '').toLowerCase().replace(/(\.gcode)?\.(3mf|stl|obj|step|gcode)$/, '').trim();

/** Where the files and model ids of each kind of thing come from. */
const SOURCES = {
  print: ['SELECT file_name AS file FROM prints WHERE id = ?'],
  project: ['SELECT file_name AS file FROM prints WHERE project_id = ?', 'SELECT file, model_id FROM planned_prints WHERE project_id = ?',
    'SELECT model_id FROM wishes WHERE project_id = ?'],
  product: ['SELECT model_id FROM products WHERE id = ?', `SELECT p.file_name AS file FROM print_products x JOIN prints p ON p.id = x.print_id
    JOIN product_variants v ON v.id = x.variant_id WHERE v.product_id = ?`],
};

/** Files and model ids the query asks about. @param {any} db @param {URLSearchParams} query */
function asked(db, query) {
  const names = new Set(query.getAll('file').map(baseName)), ids = new Set();
  for (const [kind, statements] of Object.entries(SOURCES)) {
    const id = Number(query.get(kind));
    if (!id) continue;
    for (const row of statements.flatMap((sql) => db.prepare(sql).all(id))) {
      names.add(baseName(row.file));
      ids.add(row.model_id);
    }
  }
  names.delete('');
  return { names, ids };
}

/** One hint for a model, or nothing. @param {Record<string, any>} m @returns {Record<string, any>[]} */
function hintOf(m) {
  const kind = licenseKind(String(m.license));
  if (!kind) return [];
  return [{ model: m.name, license: m.license, kind, text: TEXTS[kind](String(m.designer || '').trim() || 'den Urheber') }];
}

/** @typedef {{ licenseRoutes: (req: any, res: any, parts: string[]) => Promise<boolean> }} CoreLicenseHint */

/** Core part: adds the route "license-hints". @param {any} core @returns {void} */
export function createLicenseHint(core) {
  /** The hints for the things a query names. @param {URLSearchParams} query @returns {Record<string, any>[]} */
  function licenseHints(query) {
    const { names, ids } = asked(core.db, query);
    const models = core.db.prepare("SELECT id, name, file, ext_path, license, designer FROM models WHERE COALESCE(license, '') <> ''").all();
    return models.filter((/** @type {Record<string, any>} */ m) => ids.has(m.id) || names.has(baseName(m.file)) || names.has(baseName(m.ext_path)))
      .flatMap(hintOf);
  }
  /** Routes of the area "license-hints". @param {any} req @param {any} res @param {string[]} parts @returns {Promise<boolean>} */
  async function licenseRoutes(req, res, parts) {
    if (req.method !== 'GET' || parts[1]) return false;
    core.send(res, 200, { hints: licenseHints(new URL(req.url, 'http://local').searchParams) });
    return true;
  }
  Object.assign(core, /** @satisfies {CoreLicenseHint} */ ({ licenseRoutes }));
}
