// Every second page (half 1 of 2) at 375 px and the guest page, in headless Edge with sample data: nothing reacts to a click that the
// keyboard cannot reach, and no button, link or field is without a spoken name (run 17, M3 and the low findings 7 and 8). Four scripts
// (access-names*-edge-test.mjs) share the pages and the two widths, so that each stays well below the time limit.
// Run: node tests/all.mjs access-names (ACCESS_ROUTES=a,b limits the pages, EDGE_SHOTS=folder takes pictures)
import './offline.mjs';
import { accessRun, PHONE } from './access-walk.mjs';

await accessRun(PHONE, 0);
