// german-all: allow legacy names (files and folders that earlier releases created; installer, clean-up and .dockerignore still know them)
/** Files of earlier releases that .dockerignore keeps letting through or out like their successors */
export const OLD_IGNORE_SAMPLES = ['gateway/data/pforte.db', 'gateway/data/sync-schluessel.json', 'gateway/pforte.env'];
/** Data folder of the gateway of earlier releases */
export const OLD_GATEWAY_FOLDER = 'layerholm-pforte';
/** Endings of the copies earlier releases left behind */
export const OLD_SUFFIX_RENAME = '.vor-umbenennung';
export const OLD_SUFFIX_ROLLBACK = '.vor-rueckweg';
export const OLD_SUFFIX_PRINTFILES = '.vor-printfiles';
/** Start of the name of the copy an earlier release made before a way back */
export const OLD_ROLLBACK_COPY = 'vorher-rueckweg-';
/** Copy of the state before a restore, as an earlier release named it */
export const OLD_BEFORE_RESTORE = 'vorher-2026-11-02-101010.db';
