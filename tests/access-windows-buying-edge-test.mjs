// The windows of the group “buying” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('buying', [
  'Bestellvorschlag', 'Farb-Alarm', 'Handyhalter fürs Auto (Beispiel)', 'Namensschilder für den Verein (Beispiel)', 'Neu: Filament', 'Neu: Zubehör / Sonstiges',
  'Neues Einkaufsprojekt', 'Shops suchen: Bambu Lab PLA Basic Schwarz', 'Wunsch ablehnen?', 'Druckwunsch']);
