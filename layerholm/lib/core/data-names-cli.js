// Called from docker-entrypoint.sh before the entrypoint creates folders: rename old German names in the data folder (lib/core/data-names.js).
// This gives exactly one renaming rule for the app start and for Docker. Call: node data-names-cli.js <data folder>
import { dataFoldersMigrate } from './data-names.js';

const dir = process.argv[2];
if (!dir) { console.error('Aufruf: node data-names-cli.js <Datenordner>'); process.exit(2); }
dataFoldersMigrate(dir, { env: {} });
