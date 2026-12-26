// Which address did the accounts last sign in from on the home network? Kept in memory only (no addresses in the database),
// used only for the hint on the status page: if several accounts all arrive from the same address (Docker port proxy, NAS, proxy
// not configured), the app cannot tell the devices apart (audit run 8, A8a-03).

/** maximum number of accounts the list remembers */
const ACCOUNTS_MAX = 100;
/** @type {Map<string, string>} account name → last address */
const last = new Map();

/** Remember a successful sign-in on the home network. @param {string} name @param {string} address @returns {void} */
export function loginRemember(name, address) {
  last.delete(name);
  last.set(name, address);
  if (last.size > ACCOUNTS_MAX) last.delete(last.keys().next().value);
}

/** Shared address, if at least two accounts have signed in and all came from the same address. @returns {string|null} */
export function sharedLoginAddress() {
  const addresses = new Set(last.values());
  return last.size >= 2 && addresses.size === 1 ? [...addresses][0] : null;
}
