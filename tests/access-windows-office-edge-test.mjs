// The windows of the group “office” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('office', [
  'Defekt melden', 'Foto ist nicht angekommen', 'K · Anna Alt', 'K · Familie Beispiel', 'K · Musterverein e. V. (Beispiel)', 'Kette', 'Kunde anonymisieren',
  'Mahnung zu Rechnung -', 'Neue Rechnung', 'Neue Wartungsaufgabe', 'Neuer Kunde', 'Neues Projekt', 'Rechnung -', 'Rechnung - per E-Mail',
  'Rechnung stellen: Ersatzteile Spülmaschine (Beispiel)', 'Rechnung stellen: Kette', 'Rechnung stellen: Vereinsschilder (Beispiel)', 'Stornorechnung -',
  'Stornorechnung - per E-Mail', 'Weihnachtsdeko (Beispiel)', 'Zahlungserinnerung zu -']);
