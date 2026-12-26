import { monoMs } from '../util/clock.js';
import { settingInstruction, settingSet } from '../core/setting-save.js';
import { jsonExplained } from '../util/util.js';
// Find Shelly power strips by MAC address: if a strip gets a new IP from the router, it no longer answers
// under the old one. Layerholm therefore remembers the MAC per strip, then searches for it in the same /24 network and
// carries over the assignment of the outlets, meter readings and power history to the new IP.

const HOUR_MS = 3600000;
/** query the MAC of a reachable strip anew at most this often */
const MAC_REFRESH_MS = 6 * HOUR_MS;
/** Search for a strip with a new IP: this many addresses at once, wait briefly per address, at most every 10 min */
const SCAN_BATCH = 32;
const SCAN_TIMEOUT_MS = 900;
const SCAN_EVERY_MS = 10 * 60000;
/** Addresses 1 ... 254 in the /24 network */
const LAST_HOST = 254;

/** MAC address cleaned: only hex digits, uppercase. @param {unknown} mac @returns {string} */
export const cleanMac = (mac) => String(mac || '').toUpperCase().replace(/[^0-9A-F]/g, '');

/**
 * MAC for display: "AA:BB:CC:...".
 * @param {string} mac cleaned
 * @returns {string}
 */
export const formatMac = (mac) => (mac ? mac.match(/.{2}/g).join(':') : '');

/**
 * MAC of a Shelly at this address.
 * @param {string} host
 * @returns {Promise<string|null>} null if nobody answers there
 */
async function macAt(host) {
  try {
    const r = await fetch(`http://${host}/shelly`, { signal: AbortSignal.timeout(SCAN_TIMEOUT_MS) });
    return r.ok ? cleanMac((/** @type {{ mac?: string }} */ (await jsonExplained(`Shelly ${host}`, r))).mac) : null;
  } catch { return null; /* not a Shelly */ }
}

/** Query addresses in groups until one reports the wanted MAC. @param {string[]} hosts @param {string} mac @returns {Promise<string|null>} */
async function scanForMac(hosts, mac) {
  let found = null;
  for (let i = 0; i < hosts.length && !found; i += SCAN_BATCH) {
    await Promise.all(hosts.slice(i, i + SCAN_BATCH).map(async (h) => { if ((await macAt(h)) === mac) found = h; }));
  }
  return found;
}

/**
 * Remember MAC, search strips and move them.
 * @param {import('./power.js').PowerContext} ctx
 * @returns {{ powerMacs: () => Record<string, string>, rememberMac: (ip: string) => Promise<void>, findMovedStrip: (ip: string) => Promise<void>,
 *   moveStripData: (oldIp: string, newIp: string, mac: string) => void }}
 */
export function createStripsSearch({ db, getSettings, transaction, notify, psrc, outlets, stripErr, powerConfig }) {
  /** IP → time of the last MAC query */
  const macSeen = new Map();
  /** IP → time of the last search */
  const lastScan = new Map();
  let scanning = false;
  /** Remembered MAC per strip IP. @returns {Record<string, string>} */
  const powerMacs = () => { const s = getSettings(); return s.power_macs && typeof s.power_macs === 'object' ? { ...s.power_macs } : {}; };
  /** Save MACs. @param {Record<string, string>} macs @returns {void} */
  const saveMacs = (macs) => {
    settingSet(db, 'power_macs', macs);
  };

  /** Remember the MAC of a reachable strip (ask at most every 6 hours if it is already known). @param {string} ip @returns {Promise<void>} */
  async function rememberMac(ip) {
    if (monoMs() - (macSeen.get(ip) ?? -Infinity) < MAC_REFRESH_MS && powerMacs()[ip]) return;
    macSeen.set(ip, monoMs());
    try {
      const mac = cleanMac((await psrc.shellyGet(ip, 'Shelly.GetDeviceInfo')).mac);
      if (!mac) return;
      const macs = powerMacs();
      if (macs[ip] !== mac) { macs[ip] = mac; saveMacs(macs); }
    } catch { /* try again later */ }
  }

  /**
   * All other addresses in the same /24 network that do not yet belong to a stored strip.
   * @param {string} ip
   * @param {string} base the first three numbers of the address
   * @param {string} port ":8080" or ''
   * @returns {string[]}
   */
  function scanHosts(ip, base, port) {
    const taken = new Set(powerConfig().strips);
    const hosts = [];
    for (let i = 1; i <= LAST_HOST; i++) { const h = `${base}.${i}${port}`; if (h !== ip && !taken.has(h)) hosts.push(h); }
    return hosts;
  }

  /**
   * Carry over meter readings and power history from the old to the new IP, move the MAC.
   * If a meter reading already exists under the new IP, it wins.
   * @param {string} oldIp
   * @param {string} newIp
   * @param {string} mac
   * @returns {void}
   */
  function moveStripData(oldIp, newIp, mac) {
    for (const r of db.prepare('SELECT key FROM power_meter WHERE key LIKE ?').all(`${oldIp}#%`)) {
      const newKey = newIp + r.key.slice(oldIp.length);
      if (db.prepare('SELECT 1 FROM power_meter WHERE key = ?').get(newKey)) db.prepare('DELETE FROM power_meter WHERE key = ?').run(r.key);
      else db.prepare('UPDATE power_meter SET key = ? WHERE key = ?').run(newKey, r.key);
    }
    db.prepare('UPDATE OR IGNORE power_log SET key = ? || substr(key, ?) WHERE key LIKE ?').run(newIp, oldIp.length + 1, `${oldIp}#%`);
    db.prepare('DELETE FROM power_log WHERE key LIKE ?').run(`${oldIp}#%`);
    const macs = powerMacs(); delete macs[oldIp]; macs[newIp] = mac; saveMacs(macs);
  }

  /**
   * Rewrite the outlet assignment to the new IP; for duplicates the old assignment wins.
   * @param {Record<string, string>} powerMap
   * @param {string} oldIp
   * @param {string} newIp
   * @returns {Record<string, string>}
   */
  function movedMap(powerMap, oldIp, newIp) {
    /** @type {Record<string, string>} */
    const map = {};
    for (const [k, v] of Object.entries(powerMap)) {
      const [ip, ch] = k.split('#');
      const newKey = ip === oldIp ? `${newIp}#${ch}` : k;
      if (ip === oldIp || !map[newKey]) map[newKey] = v;
    }
    return map;
  }

  /**
   * Move a strip: carry over assignment, meter readings and history from the old to the new IP and report.
   * @param {string} oldIp
   * @param {string} newIp
   * @param {string} mac
   * @returns {void}
   */
  function moveStrip(oldIp, newIp, mac) {
    const s = getSettings();
    const strips = (Array.isArray(s.power_strips) ? s.power_strips : powerConfig().strips).map((x) => (x === oldIp ? newIp : x));
    const map = movedMap(s.power_map || {}, oldIp, newIp);
    transaction(() => {
      const up = settingInstruction(db);
      up.run('power_strips', JSON.stringify([...new Set(strips)]));
      up.run('power_map', JSON.stringify(map));
      moveStripData(oldIp, newIp, mac);
    });
    for (const k of [...outlets.keys()]) if (k.startsWith(`${oldIp}#`)) outlets.delete(k);
    stripErr.delete(oldIp);
    console.log(`Strom: Leiste ${oldIp} hat jetzt die IP ${newIp} (MAC ${formatMac(mac)}). Zuordnung übernommen`);
    // no key: it happens once per stored change, and a key would silence it for good the next time
    notify('power', null, { title: '🔌 Steckdosenleiste hat eine neue IP', hash: '#settings?g=power&f=pw-outlets',
      text: `${oldIp} → ${newIp} (an der MAC-Adresse ${formatMac(mac)} erkannt). Zuordnung der Dosen und Stromverlauf gelten weiter für die neue IP.\n`
        + 'Tipp: In der FritzBox eine feste IP für die Leiste vergeben.' });
  }

  /**
   * Search the network for a strip that no longer answers (only known MAC, never two searches at once, at most every 10 min).
   * @param {string} ip
   * @returns {Promise<void>}
   */
  async function findMovedStrip(ip) {
    const mac = powerMacs()[ip];
    const parts = /^(\d+\.\d+\.\d+)\.(\d+)(:\d+)?$/.exec(ip);
    if (!mac || !parts || scanning) return;
    if (monoMs() - (lastScan.get(ip) ?? -Infinity) < SCAN_EVERY_MS) return;
    lastScan.set(ip, monoMs());
    scanning = true;
    try {
      const [, base, , port = ''] = parts;
      const found = await scanForMac(scanHosts(ip, base, port), mac);
      if (found) moveStrip(ip, found, mac);
      else console.log(`Strom: Leiste ${ip} (MAC ${formatMac(mac)}) im Netz nicht gefunden`);
    } finally { scanning = false; }
  }

  return { powerMacs, rememberMac, findMovedStrip, moveStripData };
}
