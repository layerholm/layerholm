// The windows of the group “printer” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('printer', [
  'Bambu A mini (Beispiel)', 'Bambu Lab PLA Basic · Schwarz', 'Bambu Lab PLA Basic · Weiß', 'Bambu Lab PLA Matte · Ash Grey', 'Bambu XC (Beispiel)',
  'Bett heizen', 'Bevor du verkaufst', 'Defekt melden', 'Drucker', 'Drucker sperren', 'Düse heizen', 'Filament Unger PLA+ · Signalgelb',
  'Halter Spülmaschinenkorb (Beispiel)', 'Handyständer (Beispiel)', 'Kabelclip (Beispiel)', 'Kalibrierwürfel (Beispiel)', 'Pflanztopf (Beispiel)',
  'Polymaker PolyLite ASA · Galaxy Black', 'Polymaker PolyTerra PLA · Forest Green', 'Prusa MK (Beispiel)', 'Prusament PETG · Prusa Orange',
  'SUNLU PETG · Grau', 'SUNLU PLA Silk · Gold', 'Schneeflocke (Beispiel)', 'Test PLA · Leer', 'Vereinsschild (Beispiel)', 'Voron Attrappe',
  'Werkzeughalter (Beispiel)', 'eSun PETG · Solid Blue', 'eSun PLA+ · Fire Engine Red', '🔎 Rückverfolgung: Handyständer (Beispiel)']);
