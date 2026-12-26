// The windows of the group “projects” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('projects', [
  'Angebot per E-Mail', 'Ersatzteile Spülmaschine (Beispiel)', 'Grenzen für einen vollen Tag', 'Kette', 'Neues Projekt', 'Produktfotos: Kette',
  'Produktfotos: Weihnachtsdeko (Beispiel)', 'Rechnung -', 'Rechnung stellen: Kette', 'Rechnung stellen: Weihnachtsdeko (Beispiel)', 'Ring', 'Stornorechnung -',
  'Vereinsschilder (Beispiel)', 'Weihnachtsdeko (Beispiel)']);
