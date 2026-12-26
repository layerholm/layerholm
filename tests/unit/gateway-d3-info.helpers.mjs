// Shared raw data of the guest data export checks (gateway-data-export.test.mjs and gateway-d3-info-legacy.test.mjs).

/** Raw state of the gateway for one guest with one wish. */
export const RAW = { account: { name: 'Anna', status: 'active', account_created_at: 1796872113, last_login: 1796872853, expires_at: null, permanent: false, has_strong_password: true,
  two_factor: false, recovery_codes: 0 }, invitations: [],
sessions: [{ created_at: 1796872113, last_seen: 1796872853, valid_until: 1797476913, outside: true, mfa: false }],
wishes: [{ ref: 'w1', title: 'Vase', state: 'accepted', account_created_at: 1796872200, messages: [{ sender: 'guest', text: 'Hallo', created_at: 1796872300 }],
  files: [{ name: 'vase.stl', kind: 'model', size_bytes: 2048, scan_status: 'clean', app_status: 'open', generated_at: 1796872400, picked_up_at: null }] }],
loose_files: [], login_log: [{ time: 1796872853, kind: 'login_ok', address: '192.0.2.7' }], failed_attempts_counted: 2, open_events: 0 };

/** The workshop data around the raw state (fixed clock and zone). */
export const OPTIONS = { workshop: 'Werkstatt Muster', contact: '', deleteDays: 30, ipDays: 7, zone: 'Europe/Berlin', nowSec: 1796900000 };
