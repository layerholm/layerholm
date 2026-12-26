// The twelve columns of package D2 (NAMES_VERSION 6) as the tests pin them, independent of the rename tables in lib/db/names-migration.js:
// one entry per column, `table.old=new`. Shared by tests/unit/names-d2-legacy.test.mjs and tests/rollback-d2-real-old-test.mjs.
export const D2_LIST = [
  'customers.kundenart=customer_type',
  'hotends.platz=tool_slot', 'hotends.platz_fach=slot_compartment', 'hotends.wechsler=changer', 'hotends.vermisst=missing',
  'locations.materialien=materials', 'locations.nur_status=only_status', 'locations.nur_zubehoer=only_accessories',
  'printers.kamera_url=camera_url',
  'purchase_receipt_devices.beleg_id=receipt_id', 'purchase_receipt_devices.inklusive=included',
  'spools.wiegen_g=weigh_g',
];

/**
 * The list as a map: table → old name → new name.
 * @returns {Record<string, Record<string, string>>}
 */
export function d2Names() {
  /** @type {Record<string, Record<string, string>>} */
  const out = {};
  for (const entry of D2_LIST) {
    const [path, now] = entry.split('=');
    const [table, old] = path.split('.');
    (out[table] ||= {})[old] = now;
  }
  return out;
}
