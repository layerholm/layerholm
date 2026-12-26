// In-memory gateway for the wish checks: one guest (Anna) with one wish, plus the gateway building blocks and the single view of the guest.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createCommands } from '../../layerholm/gateway/lib/commands.js';
import { openDb } from '../../layerholm/gateway/lib/db.js';
import { createInfo } from '../../layerholm/gateway/lib/info.js';
import { createWishes } from '../../layerholm/gateway/lib/wishes.js';
import { detailVisibility, getOwn } from '../../layerholm/gateway/lib/wish-data.js';
import { createWishSync } from '../../layerholm/gateway/lib/wish-sync.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'layerholm');
export const T0 = 1_800_000_000;

/**
 * In-memory gateway with one guest and one wish.
 * @param {Record<string, any>} [wish] fields of the wish (default: a vase made of PLA)
 * @returns {Record<string, any>}
 */
export function gateway(wish = {}) {
  const db = openDb(':memory:');
  /** Clock of the check. @returns {number} */
  const nowSec = () => T0;
  db.prepare('INSERT INTO accounts (id, ext_id, name, name_lower, pass_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)').run('k-anna', 7, 'Anna', 'anna', 'x', T0);
  const { ref } = createWishes({ db, nowSec }).createWish({ kid: 'k-anna', name: 'Anna' }, { title: 'Vase', material: 'PLA', ...wish });
  return { db, ref, sync: createWishSync({ db, nowSec }), commands: createCommands({ db, nowSec }), info: createInfo({ db }) };
}

/** Detail view of the guest. @param {Record<string, any>} g @returns {Record<string, any>} */
export const detail = (g) => detailVisibility(g.db, getOwn(g.db, 'k-anna', g.ref), T0);

/** Does nothing (stand-in for functions of the guest page that a test does not need). @returns {void} */
function noop() { /* nothing to do */ }

/** Attach children to an element of the mini DOM (this = element). @param {...any} kids @returns {void} */
function appendKids(...kids) { this.children.push(...kids); }

/**
 * Guest page (guest-wishes.js) in node:vm with a mini DOM: elements remember tag, text, class and children; text only comes through the text argument (textContent).
 * @param {string} name function of the page that the test calls (guestHistory, guestDetails)
 * @returns {Record<string, (...args: any[]) => any>}
 */
export function guestPage(name) {
  /** Element of the mini DOM: tag, text, class, children. @param {string} tag @param {string} [text] @param {string} [cls] @returns {any} */
  const el = (tag, text = '', cls = '') => ({ tag, text, cls, children: /** @type {any[]} */ ([]), setAttribute: noop, append: appendKids });
  const globals = { guestEl: el, guestDetail: noop, guestStart: noop, guestSend: noop, guestWithLock: noop, guestNewStart: noop,
    guestImagesRow: () => null, guestImageCard: () => null, guestPurposeText: () => '' };
  const code = fs.readFileSync(path.join(ROOT, 'gateway', 'public', 'guest-wishes.js'), 'utf8');
  return vm.runInContext(`${code}\n;({ ${name} })`, vm.createContext(globals));
}

/** All texts below an element of the mini DOM. @param {any} node @returns {string[]} */
export const texts = (node) => [node.text, ...node.children.flatMap(texts)].filter((t) => t !== '');
