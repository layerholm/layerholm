// The Home Assistant export over an empty database with the feature on, for the tests of the sensor export.
import { DatabaseSync } from 'node:sqlite';
import { createHomeAssistant } from '../../layerholm/lib/power/homeassistant.js';

/** Export with settings in memory. @param {() => any[]} collect the sensors */
export function exporterOf(collect) {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
  /** All settings, the feature switched on. */
  const getSettings = () => ({ ...Object.fromEntries(db.prepare('SELECT key, value FROM settings').all().map((r) => [r.key, JSON.parse(String(r.value))])),
    ui: { features: { homeassistant: true } } });
  /** An error with an HTTP status, as the app throws it. */
  class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
  return { db, ha: createHomeAssistant({ db, getSettings, HttpError, collect }) };
}
