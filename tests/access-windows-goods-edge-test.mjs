// The windows of the group “goods” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('goods', [
  'Bambu Mehrweg', 'Bezeichnung ändern', 'Druckplatte', 'Einschmelzmutter M (Beispiel)', 'Hotend , mm (Beispiel)', 'Isopropanol l (Beispiel)',
  'Leerspulen entsorgt', 'Leerspulen verkauft', 'Leerspulen-Sorte anlegen', 'Magnet × mm (Beispiel)', 'Neu: Hotend / Düse', 'Neue Druckplatte',
  'Neues Kleinteil', 'Neues Zubehör', 'PEI-Platte texturiert (Beispiel)', 'Stück je Packung', 'Trockenmittel kg (Beispiel)',
  'Trockenmittel kg (Beispiel): Bestand korrigieren', '⇄ „Einschmelzmutter M (Beispiel)“ zusammenführen', '⇄ „Trockenmittel kg (Beispiel)“ zusammenlegen',
  '✂ Einschmelzmutter M (Beispiel) aufteilen']);
