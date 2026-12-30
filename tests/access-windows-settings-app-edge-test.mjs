// The windows of the group “settingsApp” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('settingsApp', [
  'Gemerkte Codes', 'Keller (Beispiel)', 'Neuer Benutzer', 'Neuer Lagerort', 'Zwei-Faktor einrichten', 'chef']);
