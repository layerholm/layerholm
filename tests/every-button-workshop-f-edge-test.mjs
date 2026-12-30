// Every button of every page as "Werkstatt", part f: nothing the account sees may be refused (tests/every-button.mjs).
import { userRoleSweep } from './every-button-viewer.mjs';

await userRoleSweep('w', 5, 12);
