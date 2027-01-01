// The windows of the group “settingsDevices” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('settingsDevices', [
  'Defekt melden', 'Diagnose: Drucker', 'Kaufbeleg: Drucker', 'Kaufbeleg: Voron Attrappe · Spule am Drucker', 'Neue Mehrfarb-Einheit / Halterung',
  'Rohdaten vom Drucker (für die Fehlersuche)',
  'Spule am Drucker', 'Problem mit dem Drucker melden']);
