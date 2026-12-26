// German names that the program still reads or writes as file names, or old stored words: tests take them from here.
// This folder is exempt from the German counter (tools/german-all.mjs); the names stay until the data itself is renamed.
export const BEFORE_SNAPSHOT_PLAIN = 'vorher-2020-05-05-050505.db';
export const BEFORE_SNAPSHOT_MEDIA = 'vorher-2026-12-02-194217.db';
export const MEDIA_PACKAGE = {
  own: 'layerholm-medien-2026-12-01.tar',
  other: 'other-medien-2026-12-01.tar',
  foreign: 'foreign-medien-2026-12-01.tar',
  second: 'layerholm-medien-2026-11-30.tar',
};
export const TIMELAPSE_PRINT1 = 'druck-1-1.mp4';
export const TIMELAPSE_NONE = 'druck-9-9.mp4';
/** Packages of older versions carry German names: old path → parts of the new path */
export const OLD_TO_NEW_PATHS = {
  'bibliothek/a/b.stl': ['library', 'a', 'b.stl'], 'kaufbelege/k.pdf': ['purchase-receipts', 'k.pdf'], 'wunsch-fotos/1.jpg': ['wish-photos', '1.jpg'],
  'quarantaene/1/m.stl': ['quarantine', '1', 'm.stl'], 'druck-grafik.png': ['_files', 'print-graphic.png'], 'hintergrund.img': ['_files', 'background.img'],
  'pforte-kapseln.json': ['_files', 'gateway-capsules.json'], 'pforte-kapsel.key': ['_files', 'gateway-capsule.key'],
};
/** The old stored form of the encryption setting (German field names) */
export const oldEncryption = (/** @type {unknown} */ key) => JSON.stringify({ an: true, schluessel: key });
export const OLD_DEMO_FIELD = 'verschluesselung';
/** The wait helper of startWithApp (still called 'bis') */
/** Kind of the notification of the receipt archive (still German) */
export const ARCHIVE_NOTIFY_KIND = 'belegarchiv';
export const PHOTO_PRINT1 = 'druck-1-5.jpg';

/** Field names of a wish in the answer of the previous (German) app: the list of messages and the sender of a message */
export const OLD_WISH_FIELDS = { messages: 'nachrichten', sender: 'von' };

/** Prefix under which the way back leaves the running state for the previous version */
/** Words in the names of temporary backup files of earlier versions (".<word>-<number>.db") */
export const OLD_TEMP = { night: 'nacht', complete: 'komplett', migration: 'umzug', restore: 'einspielen' };
export const OLD_ASIDE = 'vorher-rueckweg-';
/** Old name of the Home Assistant database copy: backup_pre still writes it next to the new one (until one version after the beta) */
export const HA_COPY_OLD_NAME = 'ha-sicherung.db';
/** Old suffixes of the marker files next to a state copy (now .names and .pending) */
export const OLD_MARK = { names: '.namen', open: '.offen' };

// Old words of the storage clean-up (cleanup-test): parts of the status, kinds of the file list, fields of request and answer
export const OLD_STORAGE_PARTS = ['datenbank', 'archiv', 'fotos', 'kaufbelege', 'druckdateien', 'zeitraffer'];
export const OLD_STORAGE_KINDS = [['zeitraffer', 'timelapse'], ['fotos', 'photos'], ['archiv', 'archive'], ['druckdateien', 'printfiles'], ['warteschlange', 'queue']];
export const OLD_STORAGE_FIELDS = ['art', 'anzahl', 'eintraege', 'haengt_an', 'druck_id', 'geschuetzt', 'geloescht', 'uebersprungen', 'rueckfrage'];
export const OLD_STORAGE_KIND_FIELD = 'art';
export const OLD_STORAGE_DELETED_FIELD = 'geloescht';

// Old receipt table, folder and answer fields (purchase-receipt-several-test)
export const OLD_RECEIPT_TABLE = 'kaufbelege';
export const OLD_RECEIPT_FIELDS = { receipts: 'belege', other: 'mit' };

/** The old stored form of the backup encryption setting: its key and field names (German) */
export const OLD_ENC = { setting: 'sicherung_verschluesselung', on: 'an', key: 'schluessel', since: 'seit' };
/** The log sentence of switching the backup encryption off (German, visible in the log) */
export const ENC_OFF_LOG_LIKE = '%Verschlüsselung der Sicherungen wurde ausgeschaltet%';

// MCP tool names (still German, owner: the AI package) and the old input and answer fields of the MCP tools
export const MCP_TOOL = { search: 'lager_suchen', overview: 'lager_uebersicht', printers: 'drucker_status', queue: 'warteschlange', prints: 'drucke_letzte',
  shopping: 'einkaufszettel', shoppingAdd: 'einkaufszettel_hinzufuegen' };
export const OLD_MCP_SEARCH_INPUT = { 'suche': 'esun rot', 'auch_leere': true };
export const OLD_MCP_SEARCH_ANSWER = { count: 'anzahl', spools: 'rollen', manufacturer: 'hersteller' };
export const OLD_MCP_MANUFACTURER = 'hersteller';

// Words of the AMS questions (still German on the wire, owner: the printer package) and the old field `aktion`
export const AMS_WORD = { stock: 'lager', newSpool: 'neu', assign: 'zuordnen', no: 'nein' };
export const OLD_ACTION_FIELD = 'aktion';

// German echo fields of the backup encryption setting that older versions still read (lib/auth/legacy/backup-encryption.json)
export const BACKUP_ECHO = { on: 'an', key: 'schluessel', since: 'seit' };

// Words the user types in the Telegram bot (German command words)
export const BOT_CMD = { group: '/gruppe', image: '/bild', help: '/hilfe', stock: '/bestand' };

// A photo name of the print camera (still German), the type-check switch and option of tools/ (still German)
export const PHOTO_SIMPLE = 'druck-1.jpg';
export const NO_TS_ENV = 'LAYERHOLM_OHNE_TS';
export const ONLY_OPTION = '--nur';

// Names still German in code of other packages: the method of the Creality adapter that returns the raw state, the element ids of the guest page,
// the old settings of the gateway move, the old gateway tables, the old API area of the move package
export const GUEST_ADDRESS_IDS = { copy: 'pg-adr-kopie', change: 'pg-adr-aendern' };
export const OLD_GATEWAY_MOVE_SETTINGS = ['gast_ort', 'pforte_umzug_zustand'];
export const OLD_GATEWAY_TABLES = ['pforte_geloescht', 'pforte_dateien'];
export const OLD_MIGRATION_AREA = 'umzug';
export const OLD_GUEST_PATH = '/gast';
export const OLD_LOG_NOTICE = 'vorher';
/** File names of the gateway capsule in packages of the old state (German) */
export const OLD_GATEWAY_FILE = { key: 'pforte-kapsel.key', capsules: 'pforte-kapseln.json' };
export const OLD_KIND_FIELD = 'art';
/** The words of the yes/no column in the documentation tables (German, visible in the docs) */
export const DOC_YES = 'ja', DOC_NO = 'nein';
/** Journal of a snapshot before an update, in the old German naming (a leftover that the start cleans up) */
export const BEFORE_JOURNAL = 'vorher-2026-12-02-194216.db-journal';
/** The guest table of the old gateway state (German) */
export const OLD_GUESTS_TABLE = 'pforte_gaeste';
/** Marks that the rollback tests write into the fake program folders (the tests that read them compare with these words) */
export const MARK_NEW = 'neu', MARK_OLD = 'alt';
/** Old German field names of the wish answer (the browser still reads them through public/legacy/old-names.js). */
export const OLD_ANSWER_WISH_FIELDS = ['nachrichten', 'stand', 'von', 'neu', 'art', 'bilder', 'zwecke',
   'materialien', 'passend', 'andere', 'empfohlen', 'hilfe', 'gesehen', 'gelesen'];

/** Keys that the search for names in free texts delivered in the versions before (the page must not meet them any more). */
export const OLD_NAME_SEARCH_KEYS = ['anzahl', 'titel', 'geaendert'];
/** The accessories filter as earlier versions stored it in the browser, and its old key names */
export const OLD_ACCESSORY_FILTER = { q: '', cat: '', ort: 'Schublade', alle: true };
export const OLD_ACCESSORY_KEYS = ['ort', 'alle'];
/** Folder of the print share that the program still names in German */
export const PRINT_SHARE_FOLDER = 'Drucke';
/** German field name of the key in the stored encryption setting of earlier versions */
export const OLD_KEY_FIELD = 'schluessel';
/** A page address of earlier versions that no file of the app may link any more */
export const OLD_RECORD_PAGE = 'drucker?t=neu';

/** Suffixes an older install.sh put behind the program folder, new name -> old name (table legacy/aliases-p1.tsv, kind dir-suffix, must say the same) */
export const OLD_FOLDER_SUFFIXES = { '.new': '.neu', '.old': '.alt', '.previous': '.vorige', '.failed': '.fehlgeschlagen', '.service.old': '.service.alt', '.swap': '.tausch' };
