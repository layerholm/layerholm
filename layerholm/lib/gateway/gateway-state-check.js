// The app holds the gateway to its own list (the app is the truth, concept 7.1). A data folder of the gateway that was put back to an older state would
// otherwise let deleted and blocked guests in again: no counter shows that reliably, so the app reads the live state (GET /sync/accounts-capsule?view=state)
// and compares it itself. It only ever makes the gateway stricter (gateway-state-compare.js); accounts that neither the app nor its deletion list know are
// left alone (the app itself may come from an older backup). Deletions go the existing way (deletion queue and log).
// When: the first pass after the start, a new or restored database of the gateway, after a failed pass (the gateway was away), with every rebuild, and every
// five minutes (GATEWAY_CHECK_MS for tests). A change the owner makes meanwhile must not be turned back: both take turns (createTurns).
// Every intervention is a line in the event log with the number of the account, never with a name. When the gateway has clearly been put back (its numbers
// went down, or it lets in a deleted or blocked account again), all guests are signed out there: sessions that a password change had ended would live on.
// Old passwords cannot be told apart, so the line asks the owner to reset the access. Where the gateway is stricter than the app, the log says so once.
// Entry: createTurns() → turn(fn); createStateCheck({ ... }) → { tick, run, due }.
import { monoMs } from '../util/clock.js';
import { foreignText } from './gateway-client.js';
import { accessFields, choiceOut } from './gateway-access.js';
import { accountDiff, looserAccess, staleInvitation, stateOut } from './gateway-state-compare.js';
import { resetTableExists } from './gateway-guest-reset.js';

/** How often the app compares without another reason */
export const CHECK_EVERY_MS = 5 * 60 * 1000;
const CHECK_MIN_MS = 100;
/** The same fault is written to the log again at most this often */
const FAULT_REPEAT_MS = 30 * 60 * 1000;
const MS_PER_SEC = 1000;

const BLOCKED = 'Im Gast-Zugang war es noch freigegeben. Jetzt ist es dort gesperrt';
const LIMITED = 'Im Gast-Zugang war es noch dauerhaft. Jetzt ist es dort befristet';
const TERM = 'Im Gast-Zugang lief es länger als in der App. Jetzt gilt dort die Frist der App';
const GONE = 'Im Gast-Zugang war es noch da, obwohl es gelöscht ist. Die App löscht es dort';
const INVITATION = 'Im Gast-Zugang war ein alter Einladungslink noch offen. Er gilt jetzt nicht mehr';
const RESET = 'Im Gast-Zugang war ein alter Reset-Link noch offen. Er gilt jetzt nicht mehr';
const SIGNED_OUT = 'Der Gast-Zugang war auf einem älteren Stand. Alle Gäste sind dort abgemeldet. Alte Passwörter können wieder gelten: '
  + 'Nutze bei Bedarf auf der Seite Gäste „Zugang zurücksetzen“';
const STRICTER = 'Die App lockert nichts. Zum Angleichen den Gast auf der Seite Gäste sperren und wieder freigeben oder die Frist neu setzen';
const REFUSED = 'Der Gast-Zugang hat den Stand der App nicht übernommen. Die App versucht es wieder';
const ACCESS = 'Der Zugang von außen war im Gast-Zugang lockerer als in der App. Jetzt gilt dort die Einstellung der App';

/**
 * Changes of guests take turns: one runs after the other, in the order they were asked for.
 * @returns {<T>(fn: () => Promise<T>|T) => Promise<T>}
 */
export function createTurns() {
  /** @type {Promise<unknown>} */
  let last = Promise.resolve();
  return (fn) => {
    const run = last.then(fn);
    last = run.catch(() => { /* the error belongs to the caller of this turn */ });
    return run;
  };
}

/**
 * Beat of the comparison: five minutes, shorter for tests.
 * @param {Record<string, string|undefined>} env
 * @returns {number}
 */
export function checkEvery(env) {
  const n = Number(env.GATEWAY_CHECK_MS);
  return Number.isFinite(n) && n >= CHECK_MIN_MS ? Math.floor(n) : CHECK_EVERY_MS;
}

/**
 * @typedef {object} CheckDeps
 * @property {import('../core/types.js').Db} db
 * @property {() => ({ connection: any, status: () => Record<string, any> }|null)} gateway
 * @property {(k: string) => boolean} featOn
 * @property {() => Record<string, any>} getSettings
 * @property {{ guestIds: () => number[] }} deleteList
 * @property {{ reserve: (id: number, opt: { kind: string, appPart: boolean }) => void, catchUp: () => Promise<number> }} remove
 * @property {<T>(fn: () => Promise<T>|T) => Promise<T>} turn
 * @property {(m: string) => void} log
 * @property {{ stale: boolean, told: Set<string> }} memory what the comparison remembers between passes
 * @property {number} [everyMs]
 * @property {() => number} [nowMs]
 */
/** One comparison: the gateway, its checked state and the report of a rebuild (or none). @typedef {{ p: any, state: ReturnType<typeof stateOut>,
 *   report: { deviations: string[] }|null }} Round */

/** Numbers of the accounts with a command that still waits (block or deletion). @param {CheckDeps} d @returns {Set<number>} */
const waiting = (d) => new Set(d.db.prepare('SELECT user_id AS id FROM gateway_block_pending UNION SELECT ext_id FROM gateway_deletion').all().map((z) => Number(z.id)));

/** Numbers the app has deleted: the deletion list and the self-deletions that wait for their turn. @param {CheckDeps} d @returns {Set<number>} */
const deletedIds = (d) => new Set([...d.deleteList.guestIds(),
  ...d.db.prepare('SELECT user_id FROM gateway_delete_pending').all().map((z) => Number(z.user_id))]);

/** The guest of the app with this number, unless the app should leave the account alone. @param {CheckDeps} d @param {number} id @returns {any} */
function guestRow(d, id) {
  if (waiting(d).has(id) || deletedIds(d).has(id)) return null;
  return d.db.prepare('SELECT * FROM gateway_guests WHERE user_id = ?').get(id) ?? null;
}

/** Name an intervention in the log (and in the report). @param {CheckDeps} d @param {Round} r @param {number} id @param {string} text @returns {void} */
function say(d, r, id, text) {
  d.log(`Gast-Zugang: Konto ${id}: ${text}`);
  r.report?.deviations.push(`Konto Nr. ${id}: ${text}`);
}

/**
 * Run one command and name it; a gateway that reports no affected account is named, too.
 * @param {CheckDeps} d
 * @param {Round} r
 * @param {{ id: number, text: string, field: string, command: () => Promise<any> }} o
 * @returns {Promise<void>}
 */
async function enforce(d, r, { id, text, field, command }) {
  const answer = await command();
  say(d, r, id, Number(answer?.result?.[field] ?? 1) > 0 ? text : REFUSED);
}

/** Accounts that are on the deletion list: delete them in the gateway. @param {CheckDeps} d @param {Round} r @returns {Promise<void>} */
async function deletions(d, r) {
  const gone = deletedIds(d), queued = waiting(d);
  const { accounts, invitations, resetLinks } = r.state;
  const ids = [...new Set([...accounts, ...invitations, ...resetLinks].map((z) => z.ext_id))].filter((id) => gone.has(id) && !queued.has(id));
  if (!ids.length) return;
  d.memory.stale = true;
  for (const id of ids) { d.remove.reserve(id, { kind: 'list', appPart: false }); say(d, r, id, GONE); }
  await d.remove.catchUp();
}

/**
 * The command for one difference of an account.
 * @param {any} commands
 * @param {number} id
 * @param {any} step
 * @returns {{ id: number, text: string, field: string, command: () => Promise<any> }}
 */
function stepCommand(commands, id, step) {
  if (step.kind === 'block') return { id, text: BLOCKED, field: 'blocked', command: () => commands.block(id) };
  if (step.kind === 'limit') return { id, text: LIMITED, field: 'changed', command: () => commands.permanent(id, false) };
  return { id, text: TERM, field: 'extended', command: () => commands.extend(id, step.until) };
}

/** Block and shorten what the gateway allows beyond the app; name where it is stricter (report only). @param {CheckDeps} d @param {Round} r @returns {Promise<void>} */
async function accounts(d, r) {
  for (const account of r.state.accounts) {
    const id = account.ext_id;
    const row = guestRow(d, id);
    if (!row || (row.status !== 'active' && row.status !== 'blocked')) continue;
    const { looser, stricter } = accountDiff(row, account);
    if (looser.some((step) => step.kind === 'block')) d.memory.stale = true;
    for (const step of looser) await enforce(d, r, stepCommand(r.p.connection.commands, id, step));
    if (stricter.length) stricterSay(d, r, id, stricter);
  }
}

/**
 * The gateway is stricter than the app: the report names it every time, the log once.
 * @param {CheckDeps} d
 * @param {Round} r
 * @param {number} id
 * @param {string[]} how
 * @returns {void}
 */
function stricterSay(d, r, id, how) {
  const text = `Konto Nr. ${id}: Im Gast-Zugang ist es strenger als in der App (${how.join(', ')}). Das bleibt so`;
  r.report?.deviations.push(text);
  if (d.memory.told.has(text)) return;
  d.memory.told.add(text);
  d.log(`Gast-Zugang: ${text}. ${STRICTER}`);
}

/** After a put-back gateway: end all sessions of the guests there. @param {CheckDeps} d @param {Round} r @returns {Promise<void>} */
async function signOut(d, r) {
  if (!d.memory.stale) return;
  for (const account of r.state.accounts) if (guestRow(d, account.ext_id)) await r.p.connection.commands.sessionsEnd(account.ext_id);
  d.memory.stale = false;
  d.log(`Gast-Zugang: ${SIGNED_OUT}`);
  r.report?.deviations.push(SIGNED_OUT);
}

/** Close invitations the app has closed or replaced. @param {CheckDeps} d @param {Round} r @returns {Promise<void>} */
async function invitations(d, r) {
  const nowSec = Math.floor((d.nowMs ?? Date.now)() / MS_PER_SEC);
  for (const link of r.state.invitations) {
    const row = guestRow(d, link.ext_id);
    if (!row || !staleInvitation(row, link, nowSec)) continue;
    await enforce(d, r, { id: link.ext_id, text: INVITATION, field: 'blocked', command: () => r.p.connection.commands.blockInvitation(link.token_hash) });
  }
}

/** Is this the reset link the app holds as open? @param {CheckDeps} d @param {{ ext_id: number, token_hash: string }} link @returns {boolean} */
const resetWanted = (d, link) => resetTableExists(d.db)
  && !!d.db.prepare("SELECT 1 FROM gateway_reset_links WHERE user_id = ? AND token_hash = ? AND state = 'open'").get(link.ext_id, link.token_hash);

/** End reset links the app has withdrawn, replaced or seen used. @param {CheckDeps} d @param {Round} r @returns {Promise<void>} */
async function resetLinks(d, r) {
  for (const link of r.state.resetLinks) {
    const id = link.ext_id;
    if (!guestRow(d, id) || resetWanted(d, link)) continue;
    await enforce(d, r, { id, text: RESET, field: 'revoked', command: () => r.p.connection.commands.accessResetRevoke(id) });
    if (resetTableExists(d.db)) {
      d.db.prepare("UPDATE gateway_reset_links SET state = 'withdrawn', closed_at = ? WHERE user_id = ? AND state = 'open'")
        .run(Math.floor((d.nowMs ?? Date.now)() / MS_PER_SEC), id);
    }
  }
}

/** Set the access from outside as strict as the app has chosen it. @param {CheckDeps} d @param {Round} r @returns {Promise<void>} */
async function access(d, r) {
  const settings = d.getSettings();
  if (!looserAccess(choiceOut(settings), r.state.access)) return;
  await r.p.connection.client.runCommand('settings_set', accessFields(settings));
  d.log(`Gast-Zugang: ${ACCESS}`);
  r.report?.deviations.push(ACCESS);
}

/**
 * Compare once with the gateway (inside a turn). Throws if the gateway cannot be asked or does not take a command.
 * @param {CheckDeps} d
 * @param {{ deviations: string[] }|null} [report] report of a rebuild
 * @returns {Promise<void>}
 */
async function compare(d, report = null) {
  const p = d.featOn('guest_gateway') ? d.gateway() : null;
  if (!p) return;
  const r = { p, state: stateOut(await p.connection.client.accountState()), report };
  for (const step of [deletions, accounts, invitations, resetLinks, access, signOut]) await step(d, r);
}

/**
 * The comparison with its beat.
 * @param {Omit<CheckDeps, 'memory'>} deps
 * @returns {{ tick: () => Promise<void>, run: (report?: { deviations: string[] }|null) => Promise<void>, due: (info?: { rolledBack?: boolean }) => void }}
 */
export function createStateCheck(deps) {
  const d = { ...deps, memory: { stale: false, told: new Set() } };
  const everyMs = deps.everyMs ?? CHECK_EVERY_MS;
  let last = -Infinity, asked = true, seenErrors = 0, faultAt = -Infinity;
  /** Failed passes so far; a rise means the gateway was away meanwhile. */
  const errors = () => Number(deps.gateway()?.status().errors) || 0;
  /** Compare and remember when. @param {{ deviations: string[] }|null} [report] */
  const run = async (report = null) => {
    const before = errors();
    await compare(d, report);
    last = monoMs(); asked = false; seenErrors = before;
  };
  return {
    run,
    /** Compare at the next tick, whatever the beat says. rolledBack: the numbers of the gateway went down. @param {{ rolledBack?: boolean }} [info] */
    due(info) { asked = true; if (info?.rolledBack) d.memory.stale = true; },
    /** After every successful pickup: compare if there is a reason. A fault does not stop the other steps; the next pickup tries again. */
    async tick() {
      if (!asked && errors() === seenErrors && monoMs() - last < everyMs) return;
      try { await deps.turn(() => run()); } catch (e) {
        if (monoMs() - faultAt < FAULT_REPEAT_MS) return;
        faultAt = monoMs();
        deps.log(`Gast-Zugang: Der Vergleich mit der Liste der App ging nicht durch (${foreignText(e instanceof Error ? e.message : e)}). Die App versucht es wieder`);
      }
    },
  };
}
