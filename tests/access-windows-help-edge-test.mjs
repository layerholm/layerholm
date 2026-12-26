// The windows of the group “help” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('help', [
  'Bevor du verkaufst', 'Was ist neu: alle Änderungen', '🐞 Fehler melden', '💡 Wunsch äußern', '🩺 Problem mit dem Drucker melden']);
