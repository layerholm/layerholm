// Must be the first import in server.js: some modules read environment variables already at load time, so the old names must be
// carried over to the new ones beforehand (shared/legacy-env.js).
import { legacyEnvApply, LEGACY_ENV } from '../../shared/legacy-env.js';
import { legacyUseNote } from './legacy-use.js';

// Carries the old environment variable names over to the new ones and counts them for the status page (lib/core/legacy-use.js).
for (const old of legacyEnvApply()) legacyUseNote('env', old, LEGACY_ENV.find((entry) => entry.old === old)?.name || '');
