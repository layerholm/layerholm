// Database file name in the data folder: layerholm.db.
import path from 'node:path';

/** Name of the database file */
export const DB_NAME = 'layerholm.db';

/**
 * Path of the database in the data folder.
 * @param {string} dataDir Data folder
 * @returns {string} Path of layerholm.db
 */
export const databasePath = (dataDir) => path.join(dataDir, DB_NAME);
