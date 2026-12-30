// "Problem melden" (report a problem): the server builds the finished issue text. It contains version, system, steps, room for the description and a short diagnosis,
// but no addresses, names or keys. The answer contains only the address of the issue page, the app sends nothing.
import crypto from 'node:crypto';
import { ok, startServer, client, APP } from './helpers.mjs';
import { loadScripts } from './unit/browser-source.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { reportText, plainField } from '../layerholm/lib/core/report-text.js';

/** Open "report a problem" for a printer: the page asks the running server and shows the answer; returns the window, calls and clipboard. */
async function reportDialog(issueUrl) {
  const result = { calls: [], copied: [], window: null };
  const page = loadScripts(['report-images.js', 'report-window.js', 'search-words.js', 'help.js'], {
    ROUTES: {}, document: { getElementById: () => null }, 
    /** Stand-in of the page: writeText. */
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0)', clipboard: { writeText: async (t) => { result.copied.push(t); } } },
    /** Stand-in of the page: toast. */
    esc: (s) => String(s), $: () => null, toast() {}, fail: (e) => { throw e; }, formOpenModal: (o) => { result.window = o; },
    /** Stand-in of the page: api. */
    api: async (m, p) => { result.calls.push(`${m} ${p}`); return { ...(await call.plain(m, p)).body, issue_url: issueUrl }; },
  });
  await page.helpReportIssue('diagnosis', 'Bambu Lab');
  return result;
}

const S = await startServer({ env: { LAYERHOLM_REPORT_MAIL: 'off' } }); // no mail address: the text names whom to give it to
const call = client(S.H, { strictMode: true });
try {
  await call('POST', 'auth/setup', { name: 'chef', password: crypto.randomBytes(9).toString('hex') });
  const pr = await call('POST', 'printers', { name: 'Anna Müllers X1C' });
  const cfg = await call.plain('PUT', 'printer/config', { id: pr.id, model: 'X1C', ip: '192.168.77.50', serial: '01S00A123456789', code: 'secret4711', enabled: false });
  ok(cfg.status < 300, `Drucker eingerichtet: ${cfg.status} ${JSON.stringify(cfg.body)}`);
  const r = (await call.plain('GET', 'report?kind=diagnosis&device=Windows%20PC&printer_type=Bambu%20Lab')).body;
  ok(typeof r.text === 'string' && /Version: /.test(r.text)
    && /Schritte zum Nachstellen\n-{3}/.test(r.text) && /Kurzdiagnose .*\n-{3}/.test(r.text) && !/^##/m.test(r.text), 'Text hat Version, Schritte, Kurzdiagnose');
  ok(/Beschreibung/.test(r.text) && /Gerät: Windows PC/.test(r.text)
    && /Druckertyp: Bambu Lab/.test(r.text) && /Druckermodelle: .*X1C/.test(r.text), 'Gerät, Druckertyp, Modell');
  ok(!/192\.168|Anna|Müller|01S00A|secret4711/.test(r.text), 'keine Adresse, kein Name, keine Seriennummer, kein Code im Text');
  ok(!/\/issues\/new\?.*(version|body)=/.test(String(r.issue_url || '')), 'Adresse der Issue-Seite trägt keine Angaben');
  const page = (await call.plain('GET', 'report?kind=bug&page=Lager%20%3Cb%3E%20192.168.1.2')).body.text;
  ok(/^Seite: Lager b\s*$/m.test(page) && !/192\.168/.test(page), 'Seite steht oben, ohne Sonderzeichen und Adresse');
  ok(!/Seite:/.test(r.text), 'ohne Seite keine Zeile dazu');
  const w = (await call.plain('GET', 'report?kind=wish')).body;
  ok(!/Umgebung/.test(w.text) && /Warum/.test(w.text), 'Wunsch: ohne Systemangaben');
  const x = (await call.plain('GET', 'report?kind=%3Cscript%3E')).body;
  ok(/Fehler: Beschreibung/.test(x.text), 'unbekannte Art fällt auf Fehler zurück');
  // unit: free-text entries are cleaned
  ok(!/[<>:=?]/.test(plainField('<b>x</b> a:b=c?')), 'plainField entfernt Sonderzeichen');
  ok(!/10\.0\.0\.5/.test(plainField('Server 10.0.0.5')), 'plainField entfernt IP-Adressen');
  const t = reportText({ kind: 'bug', version: '1', statusItems: [{ group: 'Drucker', state: 'warn', name: 'Anna', text: 'Anna 192.168.1.1' }] });
  ok(/Drucker: 0 Fehler, 1 Warnung/.test(t) && !/Anna|192\.168/.test(t), 'Kurzdiagnose zählt nur');
  // UI: text to copy and link to the issue page, the app opens and sends nothing itself
  const dialog = await reportDialog('https://example.org/issues/new');
  const asked = 'GET comfort/report-way,GET report?kind=diagnosis&device=Windows&printer_type=Bambu+Lab&page=';
  ok(dialog.calls.join() === asked, `nur diese zwei Abrufe: ${dialog.calls.join()}`);
  ok(/<textarea id="report-text" rows[^>]*>[^<]*Kurzdiagnose .*\n-{3}/.test(dialog.window.body) && /Druckertyp: Bambu Lab/.test(dialog.window.body)
    && /id="report-issue-link" href="https:\/\/example.org\/issues\/new"/.test(dialog.window.body) && dialog.window.submitLabel === 'Text kopieren',
  'Dialog zeigt Text, Kopierknopf und Link');
  const stays = await dialog.window.onSubmit();
  ok(stays === false && /Kurzdiagnose .*\n-{3}/.test(dialog.copied.join()) && dialog.calls.length === 2, '„Text kopieren“ legt den Text in die Zwischenablage, Fenster bleibt');
  const without = await reportDialog('');
  ok(!/report-issue-link/.test(without.window.body) && /keine Projektseite/.test(without.window.body), 'ohne Projektseite kein Link');
  const help = fs.readFileSync(path.join(APP, 'public', 'help.js'), 'utf8');
  const fn = help.slice(help.indexOf('async function helpReportIssue'));
  // source guard: forbidden pattern, the script of the report button must never open a window or send anything itself
  ok(!/window\.open|fetch\(|POST/.test(fn.slice(0, fn.indexOf('\n}'))), 'helpReportIssue öffnet und sendet nichts');
} finally { await S.stop(); }
