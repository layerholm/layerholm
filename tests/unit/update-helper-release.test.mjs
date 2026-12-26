// Update helper: situations in which it leaves the installation alone (download, release state, disk, print; see update-helper.test.mjs).
// Run: node --test tests/unit/update-helper-release.test.mjs
import { refused } from '../update-helper-refused.mjs';

refused('abgebrochener Download', (w) => { w.serve.truncate = true; }, 'download');
refused('Vorabversion', (w) => { w.serve.release.prerelease = true; }, 'not-public');
refused('Entwurf', (w) => { w.serve.release.draft = true; }, 'not-public');
refused('volle Platte', (w) => { w.put('free', '1000\n'); }, 'disk');
refused('kein Schlüssel im Helfer', (w) => { w.put('usr/local/lib/layerholm/release-signers', '# noch keiner\n'); }, 'no-key');
refused('laufender Druck', (w) => { w.serve.printing = true; }, 'printing');
refused('App antwortet nicht', (w) => { w.serve.answer = false; }, 'no-answer');
