// The windows of the group “stock” (tests/window-walk.mjs): opened one by one, names and keyboard checked.
import { windowRun } from './window-walk.mjs';

await windowRun('stock', [
  'Neu: Rolle', 'Neue Rollen: noch eingeschweißt?', 'QR-Codes drucken', 'Trocknen empfohlen', 'Wo ist noch Platz?', '🎨 Farbmischer']);
