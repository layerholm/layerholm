// german-all: allow legacy names (the real release v2026.12.17 and pages from before the update speak German names on the wire; this test compares them)
// Guest names package: the services of the gateway behind the guest interface use English names for 21 keys (purpose, wanted_by, changeable ...). The guest wire
// must not change: a guest page loaded before the update (release v2026.12.17, header X-Guest-Dialect: en) and a page of the time before that (no header, German
// names) must get the same keys from the new gateway as from the REAL previous gateway (GASTNAMEN_PREVIOUS, taken from git, started as a process), and both must
// still send requests with their old names. One scenario runs against the previous and the new gateway in both dialects; the shape of every answer (keys with the
// type of the value) must be identical, and the canary keys must be there (the comparison is not empty).
// Counter-checks: a copy of the new gateway with one answer key renamed, and one whose wish route does not translate request bodies, make the test red.
import { localDay } from './local-day.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { ok, tempDir } from './helpers.mjs';
import { appRequest, runIn, sendCommand, start } from './gateway-helpers.mjs';
import { OLD_WISH_FIELDS } from './legacy/old-gateway.mjs';
import { extractCommit } from './legacy/old-commit.mjs';
import { loadKey } from '../layerholm/gateway/lib/keys.js';
import { codeNow, newSecret } from '../layerholm/gateway/lib/totp.js';

/** The release v2026.12.17 (the guest pages of the time and the gateway behind them). */
const PREVIOUS = '6fca62c5';
const PW = 'Lila-Pinguin-Tanzt-77!';
const HOUR = 3600;
/** The app side speaks protocol 9 (German names) to both gateways: the previous one knows nothing else. */
const APP_PROTOCOL = 9;
const DAY_MS = 86400000;
const FREE_MAPS = new Set(['antworten', 'answers']);
const NEW = { 'X-Guest-Dialect': 'en' };
const ROOT = path.resolve(import.meta.dirname, '..');
const DIALECTS = [{ label: 'page of the time before (no header)', header: {}, en: false }, { label: 'page of v2026.12.17 (header en)', header: NEW, en: true }];

/**
 * Keys of a JSON value with the type of each value ("a.b[].c:string"), without the keys inside the free maps of the answers.
 * @param {any} value
 * @param {string} [prefix]
 * @returns {string[]}
 */
function shape(value, prefix = '') {
  if (Array.isArray(value)) return value.length ? [...new Set(value.flatMap((x) => shape(x, `${prefix}[]`)))] : [`${prefix}[]`];
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => (FREE_MAPS.has(k) ? [`${prefix}.${k}:map`] : shape(v, `${prefix}.${k}`)));
  }
  return [`${prefix}:${value === null ? 'null' : typeof value}`];
}

/**
 * One guest page of a dialect talking to a running gateway: every call records the status and the shape of the answer.
 * @param {{ G: string }} gateway running gateway
 * @param {{ header: Record<string, string>, en: boolean }} dialect
 * @param {Array<{ tag: string, status: number, shape: string[] }>} steps
 * @returns {(tag: string, method: string, url: string, body?: unknown, cookie?: string) => Promise<{ status: number, data: any, cookie: string }>}
 */
function pageCall(gateway, dialect, steps) {
  return async (tag, method, url, body, cookie = '') => {
    const head = { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...dialect.header };
    const r = await fetch(`${gateway.G}${url}`, { method, headers: head, body: body !== undefined ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data = {};
    try { data = JSON.parse(text); } catch { data = {}; } // not JSON
    steps.push({ tag, status: r.status, shape: shape(data) });
    if (process.env.GASTNAMEN_DEBUG) console.log(tag, r.status, text.slice(0, 160));
    return { status: r.status, data, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
}

/**
 * Invitation of a guest by the command channel of the app; returns the token of the link.
 * @param {(kind: string, fields?: any) => Promise<any>} command
 * @param {string} name
 * @param {number} ext
 * @returns {Promise<string>}
 */
async function invite(command, name, ext) {
  const t = crypto.randomBytes(18).toString('base64url');
  await command('konto_anlegen_einladung', { token_hash: crypto.createHash('sha256').update(t).digest('hex'), name, ext_id: ext,
    gueltig_bis: Math.floor(Date.now() / 1000) + HOUR, konto_laeuft_ab_am: null, dauerhaft: 1 });
  return t;
}

/**
 * Account with a second factor: the setup page, the redemption, the login that asks for the code.
 * @param {any} ctx
 * @returns {Promise<string>} cookie of the signed-in guest
 */
async function accountPhase(ctx) {
  const { call, k, values } = ctx;
  await call('info', 'GET', '/api/auth/info');
  await call('state out', 'GET', '/api/auth/state');
  const t1 = await invite(ctx.command, 'Anna', 401);
  const page = await call('invitation page', 'GET', `/api/public/einladung/${t1}`);
  const secret = newSecret();
  const pass = { [k('passwort', 'password')]: PW, [k('geheimnis', 'secret')]: secret };
  await call('invitation without code', 'POST', `/api/public/einladung/${t1}`, { ...pass, code: '' });
  const redeemed = await call('invitation with code', 'POST', `/api/public/einladung/${t1}`, { ...pass, code: codeNow(secret) });
  values.setupSecret = page.data[k('geheimnis', 'secret')];
  const login = await call('login without code', 'POST', '/api/auth/login', { name: 'Anna', [k('passwort', 'password')]: PW });
  values.loginCodeNeeded = login.data[k('code_noetig', 'code_needed')];
  await call('state in', 'GET', '/api/auth/state', undefined, redeemed.cookie);
  return redeemed.cookie;
}

/**
 * A wish with every field of the form, in the names of the page; the app answers (parts, pickup, question), the guest writes and proposes an appointment.
 * @param {any} ctx
 * @param {string} cookie
 * @returns {Promise<void>}
 */
async function wishPhase(ctx, cookie) {
  const { call, k, values, app } = ctx;
  await ctx.command('funktionen_setzen', { abholung: true, katalog: true });
  values.options = (await call('wish options', 'GET', '/api/wishes/options', undefined, cookie)).data;
  const wanted = localDay(5);
  const body = { [k('titel', 'title')]: 'Dose', link: 'https://example.org/dose', [k('farben', 'colors')]: [{ name: 'Rot', hex: '#ff0000' }], material: 'PLA',
    [k('anzahl', 'quantity')]: 2, [k('notiz', 'note')]: 'glatt', [k('zweck', 'purpose')]: 'deko', [k('wunsch_bis', 'wanted_by')]: wanted,
    [k('anfrage_id', 'request_id')]: 'a1b2c3d4e5f60718' };
  const ref = (await call('wish create', 'POST', '/api/wishes', body, cookie)).data.ref;
  values.detail0 = (await call('wish detail', 'GET', `/api/wishes/${ref}`, undefined, cookie)).data;
  await app('POST', '/sync/stand', { ref, stand: 'angenommen', teile_gesamt: 4, teile_fertig: 2 });
  await call('wish list partial', 'GET', '/api/wishes', undefined, cookie);
  await app('POST', '/sync/stand', { ref, stand: 'abholbereit', abhol_hinweis: 'Bitte nach 17 Uhr klingeln' });
  await app('POST', '/sync/stand', { ref, nachricht: { text: 'Passt Rot?', app_msg_id: 1, art: 'frage' } });
  values.detail1 = (await call('wish detail pickup and question', 'GET', `/api/wishes/${ref}`, undefined, cookie)).data;
  await call('message', 'POST', `/api/wishes/${ref}/nachricht`, { text: 'Ja, Rot passt.' }, cookie);
  await call('read', 'POST', `/api/wishes/${ref}/gelesen`, {}, cookie);
  const day = localDay(2);
  await call('appointment', 'POST', `/api/wishes/${ref}/termin`, { [k('tag', 'day')]: day, [k('zeit', 'time')]: '16:30' }, cookie);
  await call('wish detail with appointment', 'GET', `/api/wishes/${ref}`, undefined, cookie);
  await call('advise', 'POST', '/api/wishes/beraten', { [k('antworten', 'answers')]: { ort: 'draussen' } }, cookie);
  await call('wish change not allowed', 'PUT', `/api/wishes/${ref}`, { [k('titel', 'title')]: 'neu' }, cookie);
}

/**
 * Run the scenario against the gateway in a folder; every step returns its status and the shape of the answer.
 * @param {string} dir gateway folder (.../layerholm/gateway)
 * @param {{ header: Record<string, string>, en: boolean }} dialect
 * @returns {Promise<{ steps: Array<{ tag: string, status: number, shape: string[] }>, values: Record<string, any>, error?: string }>}
 */
async function scenario(dir, dialect) {
  const data = tempDir('lh-gastnamen-');
  runIn(dir, data, {}, '--create-key');
  const key = loadKey(path.join(data, 'sync-key.json')).key; // reads the key file of the previous gateway (old field name) and of the new one
  const s = await start(data, {}, dir);
  /** @type {Array<{ tag: string, status: number, shape: string[] }>} */
  const steps = [];
  /** @type {Record<string, any>} */
  const values = {};
  try {
    if (!s.running) return { steps, values, error: `gateway does not start: ${s.log()}` };
    let n = 0;
    // names of the dialect of this page: the answers and the request bodies speak them
    const ctx = { call: pageCall(s, dialect, steps), command: (/** @type {string} */ kind, fields = {}) => sendCommand(s.I, key, ++n, kind, fields, APP_PROTOCOL),
      app: appRequest(s.I, key, APP_PROTOCOL), k: (/** @type {string} */ german, /** @type {string} */ english) => (dialect.en ? english : german), values };
    await wishPhase(ctx, await accountPhase(ctx));
    // wrong passwords: the block after five tries
    for (let i = 0; i < 6; i++) await ctx.call(`wrong login ${i}`, 'POST', '/api/auth/login', { name: 'Gast', [ctx.k('passwort', 'password')]: 'falsch' });
    return { steps, values };
  } catch (e) {
    return { steps, values, error: /** @type {Error} */ (e).stack };
  } finally { await s.stop(); }
}

/**
 * Compare two runs step by step.
 * @param {Awaited<ReturnType<typeof scenario>>} a
 * @param {Awaited<ReturnType<typeof scenario>>} b
 * @returns {string[]} differences
 */
function difference(a, b) {
  if (a.error || b.error) return [`error: ${a.error || b.error}`];
  const out = [];
  if (a.steps.length !== b.steps.length) out.push(`step count ${a.steps.length} vs ${b.steps.length}`);
  a.steps.forEach((x, i) => {
    const y = b.steps[i];
    if (!y) return;
    if (x.status !== y.status) out.push(`${x.tag}: status ${x.status} vs ${y.status}`);
    const only1 = x.shape.filter((p) => !y.shape.includes(p));
    const only2 = y.shape.filter((p) => !x.shape.includes(p));
    if (only1.length || only2.length) out.push(`${x.tag}: only previous ${only1.slice(0, 4).join(',')} | only new ${only2.slice(0, 4).join(',')}`);
  });
  return out;
}

/** Names of the 21 renamed keys in the German dialect and in the English one (the answers of the gateway speak them), and the pairs for the values. */
const WIRE = [['aenderbar', 'changeable'], ['antwort_erwartet', 'answer_expected'], ['abhol_hinweis', 'pickup_note'], ['abholbereit_tag', 'ready_day'],
  ['termin_moeglich', 'appointment_possible'], ['teile_fertig', 'parts_done'], ['teile_gesamt', 'parts_total'], ['stand_text', 'state_text'], ['zweck', 'purpose'],
  ['wunsch_bis', 'wanted_by'], ['beratung', 'advice'], ['code_noetig', 'code_needed'], ['grenzen', 'limits'], ['wuensche_an', 'wishes_on'], ['endungen', 'extensions'],
  ['farbname', 'color_name']];

/**
 * What the new gateway puts on the wire for a dialect: the canary names are there, no name of the other dialect, and the values of the requests arrived.
 * @param {{ en: boolean }} dialect
 * @param {Awaited<ReturnType<typeof scenario>>} after
 * @param {(c: unknown, m: string) => void} say
 * @returns {void}
 */
function wireChecks(dialect, after, say) {
  const wire = new Set(after.steps.flatMap((x) => x.shape.flatMap((p) => p.replace(/:[a-z]+$/, '').replaceAll('[]', '').split('.'))));
  const own = WIRE.map(([german, english]) => (dialect.en ? english : german));
  const other = WIRE.map(([german, english]) => (dialect.en ? german : english));
  const missing = own.filter((c) => !wire.has(c));
  say(missing.length === 0, `names of the dialect are on the wire (missing: ${missing.join(', ')})`);
  const foreign = other.filter((c) => wire.has(c));
  say(foreign.length === 0, `no name of the other dialect (found: ${foreign.join(', ')})`);
  /** @type {(german: string) => string} */
  const name = (german) => (dialect.en ? /** @type {string} */ (WIRE.find(([g]) => g === german)?.[1]) : german);
  const d = after.values.detail0 || {};
  // both old pages (no header and header en) know only the old words: the purpose of the request comes back as the page wrote it
  const purposeOk = d[name(OLD_WISH_FIELDS.purpose)] === 'deko';
  say(purposeOk && /^\d{4}-\d\d-\d\d$/.test(d[name(OLD_WISH_FIELDS.wantedBy)]), 'purpose and wanted-by of the request are stored and shown');
  say(after.values.loginCodeNeeded === true && typeof after.values.setupSecret === 'string', 'the second factor is asked for (code needed), the setup secret is offered');
  const d1 = after.values.detail1 || {};
  say(d1[name('antwort_erwartet')] === true && d1[name('abhol_hinweis')] === 'Bitte nach 17 Uhr klingeln' && d1[name('teile_gesamt')] === 4,
    'question, hint and part list reach the page');
  say(after.values.options?.[name('grenzen')]?.[name('farbname')] === 60, 'the limits of the form carry the name of the dialect');
}

const GATEWAY_NEW = path.join(ROOT, 'layerholm', 'gateway');
const old = extractCommit(PREVIOUS, ['layerholm', 'gateway', 'server.js']);
if (!old) ok(false, `commit ${PREVIOUS} is missing`);
else {
  const GATEWAY_OLD = path.join(old, 'layerholm', 'gateway');
  for (const dialect of DIALECTS) {
    const before = await scenario(GATEWAY_OLD, dialect);
    const after = await scenario(GATEWAY_NEW, dialect);
    /** @param {unknown} c @param {string} m */
    const say = (c, m) => ok(c, `${dialect.label}: ${m}`);
    say(!before.error && before.steps.length >= 24, `the previous gateway ran the whole scenario (${before.steps.length} steps) ${before.error || ''}`);
    say(!after.error && after.steps.length === before.steps.length, `the new gateway ran the whole scenario ${after.error || ''}`);
    const diff = difference(before, after);
    say(diff.length === 0, `every answer has the keys of the previous gateway (${diff.slice(0, 3).join(' ; ')})`);
    wireChecks(dialect, after, say);
  }

  // ---- counter-checks: the test is red when the new gateway changes one answer key or does not translate request bodies ----
  /**
   * Copy of this clone with one text replaced in a file of the gateway (all places).
   * @param {string} file path below the copy
   * @param {string} from
   * @param {string} to
   * @returns {string} folder of the copy's gateway
   */
  const mutant = (file, from, to) => {
    const dir = tempDir('gastnamen-mutant-');
    fs.cpSync(path.join(ROOT, 'layerholm', 'gateway'), path.join(dir, 'gateway'), { recursive: true, filter: (src) => !src.includes('node_modules') });
    fs.cpSync(path.join(ROOT, 'layerholm', 'shared'), path.join(dir, 'shared'), { recursive: true });
    const target = path.join(dir, 'gateway', ...file.split('/'));
    const text = fs.readFileSync(target, 'utf8');
    if (!text.includes(from)) throw new Error(`"${from}" is not in ${file} any more: adjust the counter-check`);
    fs.writeFileSync(target, text.replaceAll(from, to));
    return dir;
  };
  const renamed = mutant('lib/wish-data.js', 'answer_expected: answerExpected', 'answer_expectd: answerExpected');
  const untranslated = mutant('lib/wish-api.js', 'guestBody(await readJson(c.req))', 'await readJson(c.req)');
  try {
    const german = DIALECTS[0];
    const previousRun = await scenario(path.join(old, 'layerholm', 'gateway'), german);
    const wrongKey = await scenario(path.join(renamed, 'gateway'), german);
    ok(difference(previousRun, wrongKey).length > 0 || Boolean(wrongKey.error), 'counter-check: an answer key renamed on the new side only makes the comparison red');
    const english = DIALECTS[1];
    const noBody = await scenario(path.join(untranslated, 'gateway'), english);
    const purpose = noBody.values.detail0?.purpose;
    ok(Boolean(noBody.error) || purpose !== 'decor', 'counter-check: without the translation of request bodies the purpose of the request is lost');
  } finally {
    fs.rmSync(renamed, { recursive: true, force: true });
    fs.rmSync(untranslated, { recursive: true, force: true });
  }
}
