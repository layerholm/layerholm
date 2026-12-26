// Chips: read/write OpenSpool, NDEF from raw data (ESP32), OpenPrintTag via raw NDEF data
import { ok } from './helpers.mjs';
const L = '../layerholm/lib/labels/spooltags.js';
const { decodeOpenSpool, encodeOpenSpool, ndefRecords, decodeNdefSpool, encodeOpenPrintTag, OPT_MIME, OSP_MIME } = await import(L);
const d = decodeOpenSpool({ protocol: 'openspool', version: '1.0', type: 'PETG', color_hex: 'FF8800', brand: 'Polymaker', min_temp: '230', max_temp: '250' });
ok(d.format === 'OpenSpool' && d.material === 'PETG' && d.color_hex === '#ff8800' && d.brand === 'Polymaker' && d.nozzle_min === 230 && d.nozzle_max === 250, `lesen: ${JSON.stringify(d)}`);
let bad = ''; try { decodeOpenSpool({ protocol: 'other' }); } catch (e) { bad = e.message; }
ok(/Kein OpenSpool/.test(bad), 'fremdes JSON abgelehnt');
const enc = encodeOpenSpool({ manufacturer: 'eSun', material: 'PLA+ Matte', color_hex: '#c8102e' }, { nozzle_temp: '205–215 °C' });
const eo = JSON.parse(enc);
ok(eo.protocol === 'openspool' && eo.type === 'PLA+' && eo.subtype === 'Matte' && eo.color_hex === 'C8102E' && eo.min_temp === '205' && eo.max_temp === '215', `schreiben: ${enc}`);
const back = decodeOpenSpool(enc);
ok(back.material === 'PLA+ Matte' && back.color_hex === '#c8102e', 'Hin und zurück gleich');
// Raw NDEF data as from the NTAG (page 4 ff.): TLV 03, short record MIME
const rec = (type, payload) => { const t = Buffer.from(type, 'latin1'); const p = Buffer.from(payload); return payload.length < 256 ? Buffer.concat([Buffer.from([0xd2, t.length, p.length]), t, p]) : Buffer.concat([Buffer.from([0xc2, t.length]), Buffer.from([0, 0, p.length >> 8, p.length & 255]), t, p]); };
const tlv = (m) => Buffer.concat([Buffer.from(m.length < 255 ? [0x03, m.length] : [0x03, 0xff, m.length >> 8, m.length & 255]), m, Buffer.from([0xfe])]);
const raw1 = tlv(rec(OSP_MIME, enc));
const r1 = decodeNdefSpool(ndefRecords(raw1));
ok(r1 && r1.format === 'OpenSpool' && r1.brand === 'eSun', `ESP32-Rohdaten OpenSpool: ${r1 && r1.material}`);
const opt = encodeOpenPrintTag({ manufacturer: 'Prusament', material: 'PETG', weight_g: 1000, remaining_g: 640, color_hex: '#fa6831' });
const r2 = decodeNdefSpool(ndefRecords(Buffer.concat([Buffer.from([0x00, 0x00]), tlv(rec(OPT_MIME, opt))])));
ok(r2 && r2.format === 'OpenPrintTag' && r2.brand === 'Prusament' && r2.remaining_g === 640, `ESP32-Rohdaten OpenPrintTag: ${r2 && JSON.stringify({ b: r2.brand, rest: r2.remaining_g })}`);
ok(decodeNdefSpool(ndefRecords(tlv(rec('text/plain', 'hello')))) === null && ndefRecords(Buffer.from([0xfe])) === null, 'anderer Inhalt → nichts');
