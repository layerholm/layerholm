// Old German names that tests of the names work still need (alias and way-back checks). Only this folder may hold them.
/** Old field of the diagnosis start request (now `seconds`) */
export const OLD_DIAG_SECONDS = 'sekunden';
/** Old fields of diagnosis answers (they must not appear any more) */
export const OLD_DIAG_ANSWER_FIELDS = ['sekunden', 'zustand', 'eintraege', 'verworfen', 'dateiname'];
/** Old keys of the roundings of "What does that cost?" (still accepted in a request) */
export const OLD_ROUNDINGS = { up_1: 'auf1', up_050: 'auf50', up_5: 'auf5', exact: 'keine' };
/** Old name of the gateway service of the Linux installer, and the copies the installer made when it renamed or rolled back */
export const OLD_GW_SERVICE = 'layerholm-pforte.service';
export const OLD_GW_UNIT_BEFORE_RENAME = 'layerholm-pforte.service.vor-umbenennung';
export const OLD_GW_UNIT_BEFORE_ROLLBACK = 'layerholm-gateway.service.vor-rueckweg';
export const OLD_GW_ENV_BEFORE_RENAME = 'pforte.env.vor-umbenennung';
export const OLD_GW_ENV_BEFORE_ROLLBACK = 'pforte.env.vor-rueckweg';
export const OLD_GW_NAME = 'layerholm-pforte';
/** Copies of the settings file that the installer made on the way (old names) */
export const OLD_ENV_BEFORE_RENAME = 'layerholm.vor-umbenennung';
export const OLD_ENV_BEFORE_ROLLBACK = 'layerholm.vor-rueckweg';
/** Old fields of a wish appointment (now done_by and a check date) */
export const OLD_WISH_DONE_BY = 'fertig_bis';
export const OLD_WISH_CHECK_FIELD = 'termin_pruefung';
/** Old prefix of the state copy the program makes before a restore or an update (now before-) */
export const OLD_BEFORE_PREFIX = 'vorher-';
/** Old setting of the backup encryption (now backup_encryption) and the German echo fields stored in it for earlier versions */
export const OLD_BACKUP_ENCRYPTION_SETTING = 'sicherung_verschluesselung';
export const OLD_BACKUP_ENCRYPTION_ECHO = { enabled: 'an', key: 'schluessel', since: 'seit' };
/** Old setting keys (and old value) that the settings route still names when someone sends them */
export const OLD_SETTING_USAGE = { key: 'nutzungsart', value: 'verkauf' };
export const OLD_SETTING_CAL_HOURS = 'kal_stunden';
/** Old name of a complete package (now layerholm-complete-…) */
export const OLD_COMPLETE_PACKAGE = 'layerholm-komplett-2026-11-25-0300.tar';
