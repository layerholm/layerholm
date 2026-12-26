// The windows of the group “settingsSystem” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('settingsSystem', [
  'Beispieldaten entfernen', 'Neuer Webhook', 'Rollen aus Spoolman übernehmen', '⚠ Alles zurücksetzen']);
