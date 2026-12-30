// Every answer of the help leads somewhere: a new question without a link, or one that lost its place, turns this red.
// Whether each link really arrives is clicked through by tests/help-walk-*-edge-test.mjs.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

/** Questions without a link: the answer happens outside the app, or names no page. A new entry here needs a reason. */
const NO_LINK = [
  // the button it names stands on the help page itself, where the answer is read
  'Zeigt mir die App, wo alles ist?',
  'Komma oder Punkt: Wie tippe ich Zahlen ein?',
  'Wie bekomme ich die App aufs Handy?',
  'Wie heißt die Adresse von Layerholm?',
  'Nach einem Update sieht die App am Handy noch alt aus.',
  'Gibt es Schnellzugriffe auf dem Startbildschirm?',
  'Windows: Warum erreicht das Handy die App nicht?',
];
/** Questions that lead to one card, field or button, not only to a page. */
const PRECISE = {
  'Findet die App meinen Drucker im Netz?': 'f=printer-find',
  'Kann ich einen Aufkleber auf den Drucker kleben, der seine Seite öffnet?': 'f=printer-sticker',
  'Kann ich mir zu einem Drucker etwas notieren?': 'f=printer-note',
  'Gibt es einen Notfall-Knopf?': 'f=b-emergency-stop',
  'Wo schalte ich meinen Drucker aus oder ein?': 'f=ppow-box',
  'Wie sichere ich meine Daten?': 'f=backup-settings',
  'Kann ich Rechnungen erst ausprobieren?': 'f=test-mode-card',
  'Wie trage ich ein Teil als Fehldruck ein?': 'f=d-list',
  'Gibt es ein Protokoll?': 'f=lg-q',
  'Gibt es QR-Deckel für 3- und 5-kg-Spulen?': 'do=caps',
};

/** The questions as the app has them: [group, question, answer, search words, address]. */
function questions() {
  // every name the texts put into themselves (a notice, a term) stands for itself here
  const stub = { has: () => true, get: (t, k) => (k in t ? t[k] : k in globalThis ? globalThis[k] : String(k)) };
  const sources = ['help-data.js', 'help-faq-1.js', 'help-faq-2.js'].map((file) => readFileSync(new URL(`../../layerholm/public/${file}`, import.meta.url), 'utf8'));
  // copied into an array of this realm, so that it compares as equal
  return Array.from(vm.runInContext(`${sources.join('\n;\n')}\n;HELP_DATA`, vm.createContext(new Proxy({}, stub))).faq);
}

test('a question without a link is on the list, with no other', () => {
  const without = questions().filter((q) => !q[4]).map((q) => q[1]);
  assert.deepEqual(without, NO_LINK);
});

test('questions about one button or card lead to it', () => {
  const byQuestion = new Map(questions().map((q) => [q[1], q[4]]));
  for (const [question, place] of Object.entries(PRECISE)) {
    assert.ok(byQuestion.has(question), `question is gone: ${question}`);
    assert.ok(byQuestion.get(question).includes(place), `${question}: ${byQuestion.get(question)} lacks ${place}`);
  }
});
