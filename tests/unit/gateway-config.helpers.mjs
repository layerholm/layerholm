// Shared data folder of the gateway configuration checks (gateway-setup-files.test.mjs and gateway-config-legacy.test.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { tempDir } from '../../tools/temp-run.mjs';

/** Empty data folder for a test. */
export const folder = () => tempDir('lh-gateway-config-');
