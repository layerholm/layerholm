'use strict';
/* Layerholm – Switch-over assistant (switch-over page): adopt data from other programs, step by step. */
// Prefix: switchover – global names in this file are named switchover… or SWITCHOVER_… (checked by tools/global-names.mjs)

/* ================= Switcher assistant ================= */
const SWITCHOVER = {
  spoolman: { t: 'Spoolman', steps: [
    ['Rollen übernehmen',
      'Einstellungen › Datensicherung & Export › Import: Rollen direkt aus Spoolman übernehmen (Adresse deines Spoolman eintragen), Vorschau prüfen, übernehmen.',
        '#settings?g=backup&f=import-settings'],
    ['Klipper/OctoPrint weiter melden lassen',
      'Layerholm hat eine Spoolman-Schnittstelle: Funktion „Spoolman-Schnittstelle“ einschalten und in Moonraker/OrcaSlicer die Adresse von Layerholm statt Spoolman eintragen.',
        '#settings?g=features&f=f_spoolman'],
    ['Etiketten', 'Neue QR-Deckel und Fachschilder unter Etiketten drucken. Alte Spoolman-Etiketten gelten nicht mehr.', '#labels']] },
  excel: { t: 'Excel- oder Google-Tabelle', steps: [
    ['Vorlage holen', 'Einstellungen › Datensicherung & Export › Import: Vorlage für Rollen (und Ausgaben, Drucker, Druck-Historie) herunterladen.',
      '#settings?g=backup&f=import-settings'],
    ['Spalten zuordnen', 'Lade deine Tabelle als CSV oder Excel hoch. Die App erkennt die Spalten, du prüfst die Vorschau und übernimmst. Den Import kannst du zurücknehmen.',
      '#settings?g=backup&f=import-settings'],
    ['Lagerorte anlegen', 'Einstellungen › Lager: Regale und Boxen anlegen (auch Unterorte, z. B. „Regal 2 › Box 3“).', '#settings?g=stock&f=loc-list']] },
  bambu: { t: 'Bambu Handy / Bambu-Cloud', steps: [
    ['Drucker im Heimnetz verbinden',
      'Trag in den Einstellungen beim Drucker IP, Seriennummer und Zugangscode ein (am Drucker unter Netzwerk). Danach kommen Live-Daten, AMS und Drucke automatisch.',
      '#settings?g=printer'],
    ['Alte Drucke (optional)',
      'Bambu Handy hat keinen Export. Wer eine eigene Liste geführt hat, holt sie über Einstellungen › Datensicherung & Export › Import (Vorlage „Druck-Historie“). Sonst ' +
        'zählt die App ab jetzt.', '#settings?g=backup&f=import-settings'],
    ['AMS übernehmen', 'Mit „AMS automatisch erkennen“ legt die App deine AMS selbst an; Rollen ordnest du per QR-Scan den Fächern zu.', '#ams']] },
  paper: { t: 'Zettel, Kopf oder gar nichts', steps: [
    ['Erste Rollen erfassen', 'Im Lager „+“: Hersteller, Material, Farbe eintragen. Den Farbcode schlägt die App aus den Farbtabellen der Hersteller vor.', '#stock'],
    ['QR-Deckel drucken', 'Mehr › Etiketten & QR-Deckel: drucken, auf die Spulen kleben. Danach öffnet ein Scan die Rolle.', '#labels'],
    ['Drucker verbinden', 'Leg den Drucker in den Einstellungen an. Dann bucht die App den Verbrauch selbst.', '#settings?g=printer']] },
  other: { t: 'Andere App (CSV-Export)', steps: [
    ['Export aus der alten App', 'In der alten App eine CSV-Datei der Rollen (und wenn möglich der Drucke) exportieren.', ''],
    ['Import mit Vorlage', 'Einstellungen › Datensicherung & Export › Import: Datei hochladen, Spalten zuordnen, Vorschau prüfen, übernehmen.',
      '#settings?g=backup&f=import-settings'],
    ['Handbuch „Umstieg“', 'Im Handbuch (Mehr › Handbuch & PDFs) steht der Umstieg Schritt für Schritt.', '#pdfs']] },
};
/**
 * Choice of the source in the switch-over assistant with the number of completed steps.
 * @param {Object<string, number>} done ticked steps (“source:index”)
 * @returns {string} HTML
 */
function switchoverOverviewHtml(done) {
  const items = Object.entries(SWITCHOVER).map(([key, source]) => {
    const doneCount = Object.keys(done).filter((x) => x.startsWith(`${key}:`)).length;
    return `<a class="item" href="#switchover?from=${key}"><span class="grow"><b>${esc(source.t)}</b><div class="line2">${source.steps.length} Schritte${doneCount
      ? ` · ${doneCount} erledigt` : ''}</div></span><span class="chev-r">›</span></a>`;
  }).join('');
  return `<p class="muted" data-css="margin:0 2px 10px">Wähle, woher du kommst. Die App zeigt die passenden Schritte, abtippen musst du nichts.</p>
      <div class="card">${items}</div>`;
}
/**
 * Steps for a source to tick off.
 * @param {string} from Key from SWITCHOVER
 * @param {Object<string, number>} done ticked steps
 * @returns {string} HTML
 */
function switchoverStepsHtml(from, done) {
  const source = SWITCHOVER[from];
  const steps = source.steps.map(([title, description, link], i) =>
    `<div class="item"><label class="check" data-css="align-self:flex-start"><input type="checkbox" data-step="${from}:${i}"${done[`${from}:${i}`] ? ' checked' : ''}></label>
      <span class="grow"><b>${i + 1}. ${esc(title)}</b><div class="line2">${esc(description)}</div></span>${link
        ? `<a class="btn sm" href="${link}">Öffnen</a>` : ''}</div>`).join('');
  const who = byRole('', '<p class="muted small">Was unter Einstellungen steht, macht ein Admin.</p>');
  return `${who}<p data-css="margin:0 2px 10px"><a href="#switchover">‹ Andere Herkunft</a></p><div class="section-title"><span>Von ${esc(source.t)}</span></div>
    <div class="card">${steps}</div>
    <p class="muted small">Die Häkchen speichert die App nur auf diesem Gerät.</p>`;
}
/** Switch-over page (with a source parameter); ticks are only remembered on this device. @param {URLSearchParams|undefined} qs @returns {void} */
function renderSwitchover(qs) {
  routerSetTitle('Daten übernehmen'); routerSetTopinfo('');
  const from = qs && legacyValue('switchSource', legacyParam(qs, 'from'));
  const done = store.get('switchoverDone', {});
  if (!from || !SWITCHOVER[from]) { view.innerHTML = switchoverOverviewHtml(done); return; }
  view.innerHTML = switchoverStepsHtml(from, done);
  /** @type {HTMLInputElement[]} */ ($$('[data-step]')).forEach((c) => c.addEventListener('change', () => {
    const doneSteps = store.get('switchoverDone', {});
    if (c.checked) doneSteps[c.dataset.step] = 1; else delete doneSteps[c.dataset.step];
    store.set('switchoverDone', doneSteps);
  }));
}
ROUTES.switchover = renderSwitchover;
