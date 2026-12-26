// german-all: allow legacy names (the German format of the guest data export for a page that sends no X-Guest-Dialect header)
// Audit run 11, round 3, bk3-E and g17: the old German format of the export stays the same for old pages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { infoText, guestInfoGerman } from '../../layerholm/gateway/legacy/info-guest-de.js';
import { OPTIONS, RAW } from './gateway-d3-info.helpers.mjs';

const A = guestInfoGerman({ raw: RAW, ...OPTIONS });

test('bk3-E (alt): keine Unix-Sekunden mehr, Zeiten als ISO und auf Deutsch', () => {
  const text = JSON.stringify(A);
  assert.ok(!/1796872\d{3}/.test(text), 'keine rohen Sekunden');
  assert.equal(A.pforte.konto.angelegt_am, new Date(1796872113 * 1000).toISOString());
  assert.match(A.pforte.konto.angelegt_am_lesbar, /^\d{2}\.\d{2}\.\d{4}, \d{2}:\d{2} Uhr$/);
  assert.equal(A.pforte.konto.laeuft_ab_am, null, 'Gegenprobe: ohne Frist bleibt null stehen');
  assert.match(A.erstellt_lesbar, /Uhr$/);
});

test('bk3-E (alt): verständliche Schlüssel und Werte statt aussen, mfa, scan_status', () => {
  const s = A.pforte.sitzungen[0];
  assert.equal(s.von_ausserhalb_des_heimnetzes, true);
  assert.equal(s.mit_zwei_faktor_angemeldet, false);
  assert.ok(!('aussen' in s) && !('mfa' in s));
  const d = A.pforte.wuensche[0].dateien[0];
  assert.equal(d.virenpruefung, 'geprüft, nichts gefunden');
  assert.equal(d.pruefung_durch_werkstatt, 'noch offen');
  assert.equal(A.pforte.anmeldeprotokoll[0].art, 'Anmeldung');
  assert.equal(A.pforte.wuensche[0].stand, 'accepted', 'Gegenprobe: Stand des Wunschs bleibt unverändert');
  assert.equal(A.pforte.wuensche[0].titel, 'Vase');
});

test('bk3-E (alt): Rahmen mit Zwecken, Empfängern, Fristen, Rechten und Beschwerderecht; leerer Kontakt bekommt einen Satz', () => {
  assert.ok(A.zwecke.length >= 3);
  assert.match(A.empfaenger, /Werkstatt/);
  assert.match(A.fristen.konto, /30 Tage/);
  assert.match(A.fristen.internetadressen, /7 Tage/);
  assert.match(A.rechte, /Auskunft/);
  assert.match(A.beschwerde, /Aufsichtsbehörde/);
  assert.match(A.verantwortlich.kontakt, /Kein Kontakt/);
  const withValue = guestInfoGerman({ raw: RAW, workshop: 'W', contact: 'datenschutz@example.org', deleteDays: 14, ipDays: 3, zone: 'Europe/Berlin', nowSec: 1796900000 });
  assert.equal(withValue.verantwortlich.kontakt, 'datenschutz@example.org');
  assert.match(withValue.fristen.konto, /14 Tage/, 'die Fristen folgen den Einstellungen');
});

test('bk3-E (alt): der Text zum Lesen enthält Frist, Rechte und die Daten, aber keine Schlüsselnamen wie aussen', () => {
  const t = infoText(A);
  assert.match(t, /Deine Rechte/);
  assert.match(t, /Kontakt für Datenschutzfragen/);
  assert.match(t, /Angelegt am: \d{2}\.\d{2}\.\d{4}/);
  assert.ok(!/\baussen\b|\bmfa\b|scan_status/.test(t));
  assert.match(t, /Titel: Vase/);
});
