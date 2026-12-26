// The windows of the group “settingsApp” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('settingsApp', [
  'Gemerkte Codes', 'Neuer Benutzer', 'Neuer Lagerort', 'Regal (Beispiel)', 'Zwei-Faktor einrichten', 'chef']);
