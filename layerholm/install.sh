#!/usr/bin/env bash
# Layerholm – install/update in a Debian LXC (Debian 12 or 13)
# Call as root:  bash layerholm/install.sh
# Run it again = update (the data is kept).
set -euo pipefail
# C.UTF-8 exists on every Debian. A shell opened with "pct enter" or over SSH often brings a language the machine does not know, then perl and
# apt warn for pages. Only this script and what it starts are affected, not the language of the user.
export LANG=C.UTF-8 LC_ALL=C.UTF-8

# ---- Old names of the environment variables (R32 stage 2) ----
# The table old -> new is shared/legacy-env.tsv (one file for app, gateway and scripts). Here the rows with scope "install" count.
# Rule as in shared/legacy-env.js: if the new name is set (even empty), it wins and the old one is ignored; otherwise the value of the old name is used under
# the new name. The old name leaves the environment, and a line says which name to use.
LEGACY_TSV="${LEGACY_ENV_FILE:-$(cd "$(dirname "$0")" && pwd)/shared/legacy-env.tsv}"
# legacy_old_name <new name>: the old name from the table (empty if there is none or the table is missing)
legacy_old_name() {
  local a b rest
  [ -f "${LEGACY_TSV:-}" ] || return 0
  # builtins only (no awk): this runs in a subshell for every setting, and a process start is expensive on Windows (tests)
  while IFS=$'\t' read -r a b rest || [ -n "$a" ]; do
    case "$a" in '#'*) continue ;; esac
    if [ "$b" = "$1" ]; then printf '%s\n' "$a"; return 0; fi
  done < "$LEGACY_TSV"
  return 0
}
legacy_install_env() {
  local old new scope old_value new_set
  [ -f "${LEGACY_TSV:-}" ] || return 0
  while IFS=$'\t' read -r old new scope || [ -n "$old" ]; do
    [ "${scope:-}" = install ] || continue
    case "$old$new" in ''|*[!A-Z0-9_]*) continue ;; esac   # only names made of capital letters, digits and _ (as in docker-entrypoint.sh): never a field in eval
    eval "old_value=\"\${$old:-}\"; new_set=\"\${$new+x}\""
    [ -n "$old_value" ] || continue
    if [ -z "$new_set" ]; then
      printf -v "$new" '%s' "$old_value"; export "$new"
      echo "Hinweis: $old ist veraltet, bitte $new verwenden (der alte Name gilt vorerst weiter)."
    else
      echo "Hinweis: $old ist veraltet und wird ignoriert, weil $new gesetzt ist."
    fi
    unset "$old"
  done < "$LEGACY_TSV"
}
legacy_install_env
# legacy_name_note <old name> <new name>: records that an old script, switch, service or file name was used (a line in <data folder>/legacy-names.tsv:
# time, old, new). More > Status in the app shows them under "Old names"; this shows whether the old names can go. Never an error, only the last 50 lines.
# legacy_name_write <file> <old> <new>: the writing itself, with the rights of the owner of the folder (see below).
legacy_name_write() {
  { printf '%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$2" "$3" >> "$1" && tail -n 50 "$1" > "$1.new" && cat "$1.new" > "$1" && rm -f "$1.new"; } 2>/dev/null || true
  chmod 644 "$1" 2>/dev/null || true
}
legacy_name_note() {
  local d="${DATA_DIR:-${LAYERHOLM_ROOT:-}/var/lib/layerholm}" f owner
  [ -d "$d" ] || return 0
  f="$d/legacy-names.tsv"
  # As root the script runs in the folder of the app user: a link there must not write or switch anything outside (append, cat >, chmod follow links),
  # and a pipe would let the script wait for ever.
  if [ -L "$f" ] || [ -L "$f.new" ] || { [ -e "$f" ] && [ ! -f "$f" ]; } || { [ -e "$f.new" ] && [ ! -f "$f.new" ]; }; then return 0; fi
  # Between the check above and the writing the app user could still swap the file for a link: root therefore writes as the owner of the folder.
  # An older run left the file to root; chown -h changes a link itself, never its target. Without runuser (never on Debian) nothing is noted.
  owner="$(stat -c %U "$d" 2>/dev/null || true)"
  if [ "$(id -u)" != 0 ] || [ "$owner" = root ]; then legacy_name_write "$f" "$1" "$2"; return 0; fi
  if [ -z "$owner" ] || ! command -v runuser >/dev/null 2>&1; then return 0; fi
  if [ -e "$f" ]; then chown -h "$owner" "$f" 2>/dev/null || true; fi
  runuser -u "$owner" -- bash -c "$(declare -f legacy_name_write); legacy_name_write \"\$@\"" bash "$f" "$1" "$2" 2>/dev/null || true
  return 0
}
# env_file_rewrite <file>: switch old names in a settings file (NAME=value) to the new ones. The value stays, the old line is replaced.
# If the new name is already in the file, the old line is dropped (the new one counts anyway). Before that a copy <file>.<suffix of the rename copy> is made once.
# The file is overwritten in place (cat >): owner and rights stay, which matters for the old gateway settings file. Links are never touched.
env_file_rewrite() {
  local f="$1" old new scope work names changed=0
  [ -f "$f" ] && [ ! -L "$f" ] && [ -f "${LEGACY_TSV:-}" ] || return 0
  work="$(mktemp)"; cat "$f" > "$work"
  # names set in the file, read once (" A B "): a table row whose old name is not in it needs no grep of its own (56 rows, a process each, were the slow part)
  names=" $(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z0-9_]+)[[:space:]]*=.*/\2/p' "$work" | tr '\n' ' ' || true)"
  while IFS=$'\t' read -r old new scope || [ -n "$old" ]; do
    case "$old" in ''|'#'*) continue ;; esac
    case "$old" in *[!A-Za-z0-9_]*) ;; *) case "$names" in *" $old "*) ;; *) continue ;; esac ;; esac
    grep -qE "^[[:space:]]*(export[[:space:]]+)?$old[[:space:]]*=" "$work" || continue
    if grep -qE "^[[:space:]]*(export[[:space:]]+)?$new[[:space:]]*=" "$work"; then
      sed -E -i "/^[[:space:]]*(export[[:space:]]+)?$old[[:space:]]*=/d" "$work"
    else
      sed -E -i "s/^([[:space:]]*(export[[:space:]]+)?)$old([[:space:]]*=)/\1$new\3/" "$work"
    fi
    echo "Hinweis: In $f heißt $old jetzt $new (Wert unverändert)."
    changed=1
    names=" $(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z0-9_]+)[[:space:]]*=.*/\2/p' "$work" | tr '\n' ' ' || true)"
  done < "$LEGACY_TSV"
  if [ "$changed" = 1 ]; then
    [ -e "$f${SFX_RENAME:?}" ] || cp -p "$f" "$f$SFX_RENAME"
    # a full disk empties the file: then the copy goes back (the same place on the disk)
    cat "$work" > "$f" || { cat "$f$SFX_RENAME" > "$f"; rm -f "$work"; return 1; }
    echo "Hinweis: Kopie der alten Datei: $f$SFX_RENAME"
  fi
  rm -f "$work"
}
# ---- End old names ----

# ROOT_DIR (default empty) puts something in front of all fixed paths below – only for the tests with a practice folder
ROOT_DIR="${LAYERHOLM_ROOT:-}"
NAME=layerholm
GATEWAY_SERVICE=layerholm-gateway   # service of the gateway since R32 E1a
APP_DIR="$ROOT_DIR/opt/layerholm"
DATA_DIR="$ROOT_DIR/var/lib/layerholm"
ENV_FILE="$ROOT_DIR/etc/default/layerholm"
SRC_DIR="$(cd "$(dirname "$0")" && pwd)"

if [ "$(id -u)" -ne 0 ]; then echo "Bitte als root ausführen (z. B. mit sudo)."; exit 1; fi

# ---- Start check and rollback (check run 10, BT10-01, BT10-03, BT10-05) ----------------------------------------------------
# Old names of package 1 come from the table legacy/aliases-p1.tsv (kind, old, new, note), next to this script; LEGACY_ALIAS_FILE overrides it (tests).
# Kinds read here: env (environment variable, e.g. YES), flag (command line switch), value (old value of a switch), dir (data folder names).
ALIAS_TABLE="${LEGACY_ALIAS_FILE:-$(cd "$(dirname "$0")" && pwd)/legacy/aliases-p1.tsv}"
# alias_old <kind> <new name>: the old name from the table (empty if there is none or the table is missing)
alias_old() {
  local k o n rest
  [ -f "$ALIAS_TABLE" ] || return 0
  while IFS=$'\t' read -r k o n rest || [ -n "$k" ]; do
    if [ "$k" = "$1" ] && [ "$n" = "$2" ]; then printf '%s\n' "$o"; return 0; fi
  done < "$ALIAS_TABLE"
  return 0
}
# alias_new <kind> <old name>: the new name for an old one (the name itself if it is not in the table)
alias_new() {
  local k o n rest
  if [ -f "$ALIAS_TABLE" ]; then
    while IFS=$'\t' read -r k o n rest || [ -n "$k" ]; do
      if [ "$k" = "$1" ] && [ "$o" = "$2" ]; then printf '%s\n' "$n"; return 0; fi
    done < "$ALIAS_TABLE"
  fi
  printf '%s\n' "$2"
}
# Old environment variables of the table (kind env, e.g. the old name of YES, R32 E1c-a): same rule as above, the use is noted for More > Status.
alias_env() {
  local k old new rest old_value new_set
  [ -f "$ALIAS_TABLE" ] || return 0
  while IFS=$'\t' read -r k old new rest || [ -n "$k" ]; do
    [ "$k" = env ] || continue
    case "$old$new" in ''|*[!A-Z0-9_]*) continue ;; esac
    eval "old_value=\"\${$old:-}\"; new_set=\"\${$new+x}\""
    [ -n "$old_value" ] || { unset "$old" 2>/dev/null || true; continue; }
    if [ -z "$new_set" ]; then
      printf -v "$new" '%s' "$old_value"; export "$new"
      echo "Hinweis: $old ist veraltet, bitte $new verwenden (der alte Name gilt vorerst weiter)."; legacy_name_note "$old" "$new"
    else
      echo "Hinweis: $old ist veraltet und wird ignoriert, weil $new gesetzt ist."
    fi
    unset "$old" 2>/dev/null || true
  done < "$ALIAS_TABLE"
  return 0
}
alias_env
GW_NAME_NEW=layerholm-gateway   # user and data folder of the gateway since R32 E1b (service since E1a: layerholm-gateway)
# Old names on disk come from the table. A missing table or row stops the script at once: an empty old name must never reach rm or mv.
legacy_need() {   # legacy_need <variable> <kind> <new name>
  local v
  v="$(alias_old "$2" "$3")"
  if [ -z "$v" ]; then echo "FEHLER: In $ALIAS_TABLE fehlt der alte Name zu $3 (Art $2). Das Paket ist unvollständig, es wurde nichts geändert." >&2; exit 1; fi
  printf -v "$1" '%s' "$v"
}
legacy_need GW_NAME_OLD dir layerholm-gateway   # user and data folder of the gateway until R32 E1b (old name, valid until the version after next)
legacy_need GW_SERVICE_OLD service layerholm-gateway   # service of the gateway until R32 E1a
legacy_need GW_FOLDER_OLD dir gateway   # gateway folder in the program folder until R32 E1a
legacy_need GW_ENV_OLD file gateway.env
legacy_need GW_DB_OLD file gateway.db
legacy_need GW_KEY_OLD file sync-key.json
legacy_need GW_APP_KEY_OLD file gateway-key.json
# Copy suffixes: new spelling and the old one (copies of older versions stay on disk; remove deletes both)
SFX_RENAME=.before-rename; SFX_ROLLBACK=.before-rollback; SFX_REMOVE=.before-remove; SFX_PRINTFILES=.before-printfiles
legacy_need SFX_RENAME_OLD suffix "$SFX_RENAME"
legacy_need SFX_ROLLBACK_OLD suffix "$SFX_ROLLBACK"
legacy_need SFX_REMOVE_OLD suffix "$SFX_REMOVE"
legacy_need SFX_PRINTFILES_OLD suffix "$SFX_PRINTFILES"
# Files in the gateway folder, new:old (the companions of the database first, then the database)
GW_FILES=""
for GW_NEW_FILE in gateway.db-wal gateway.db-shm gateway.db sync-key.json separation.json files; do
  legacy_need GW_OLD_FILE file "$GW_NEW_FILE"; GW_FILES="$GW_FILES $GW_NEW_FILE:$GW_OLD_FILE"
done
GW_FILES="${GW_FILES# }"
: "${GATEWAY_NAME:=$GW_NAME_NEW}"   # user and data folder that fit the gateway in the program folder (gw_names_align sets them)
# ---- Names of the gateway (R32 E1a): folder old name → gateway/, service old name → layerholm-gateway, file old settings name → gateway.env ----
# A version up to 16.12. has the old gateway folder, user and settings file; the new one has gateway/, layerholm-gateway and gateway.env. At an update and at every
# rollback gw_switch aligns service, service file and settings file with the folder found in the program folder (with a copy of the rename or rollback kind).
# The user and data folders of the gateway keep the old name.
# gw_folder: name of the gateway folder in the program folder (gateway or the old name), empty without a gateway
gw_folder() { if [ -d "$APP_DIR/gateway" ]; then echo gateway; elif [ -d "$APP_DIR/$GW_FOLDER_OLD" ]; then echo "$GW_FOLDER_OLD"; fi; return 0; }
# gw_service: service name that fits the program folder
gw_service() { case "$(gw_folder)" in "$GW_FOLDER_OLD") echo "$GW_SERVICE_OLD" ;; *) echo "${GATEWAY_SERVICE:-layerholm-gateway}" ;; esac; }
# gw_unit_path <service name>: path of the service file (the files are in the same folder)
gw_unit_path() {
  local d="${GATEWAY_UNIT:-$ROOT_DIR/etc/systemd/system/${GATEWAY_SERVICE:-layerholm-gateway}.service}"
  case "$1" in "$GW_SERVICE_OLD") echo "${d%/*}/$1.service" ;; *) echo "$d" ;; esac
}
# gw_stop: stop both services (one of them not existing is fine)
gw_stop() { systemctl stop "${GATEWAY_SERVICE:-layerholm-gateway}" 2>/dev/null || true; systemctl stop "$GW_SERVICE_OLD" 2>/dev/null || true; }
# gw_service_remove <service name> <suffix of the copy>: stop and disable the service, put the service file aside with a copy. Sets GW_WAS_ON=1 if it was on.
gw_service_remove() {
  local unit
  unit="$(gw_unit_path "$1")"
  [ -f "$unit" ] || return 0
  if systemctl is-enabled --quiet "$1" 2>/dev/null; then GW_WAS_ON=1; fi
  systemctl stop "$1" 2>/dev/null || true
  systemctl disable "$1" >/dev/null 2>&1 || true
  if [ -e "$unit$2" ]; then rm -f "$unit"; else mv "$unit" "$unit$2"; fi   # a rename needs no space
  systemctl daemon-reload 2>/dev/null || true
  echo "    Dienst $1 abgeschaltet und entfernt (Kopie der Dienstdatei: $unit$2)"
  if [ "$2" = "$SFX_RENAME" ]; then legacy_name_note "$1" "${GATEWAY_SERVICE:-layerholm-gateway}"; fi
}
# gw_dropins_carry <old service> <new service>: additions made by hand (systemctl edit, folder <service>.service.d) belong to the
# service, not to the name. Without a move they would silently vanish at the rename (e.g. GATEWAY_FILES=1). If the new name has its own already, everything stays as it is.
gw_dropins_carry() {
  local from to
  from="$(gw_unit_path "$1").d"; to="$(gw_unit_path "$2").d"
  [ -d "$from" ] && [ ! -L "$from" ] || return 0
  if [ -e "$to" ] || [ -L "$to" ]; then echo "    Hinweis: $from und $to gibt es beide; es gilt $to, $from bitte von Hand prüfen."; return 0; fi
  mv "$from" "$to"
  systemctl daemon-reload 2>/dev/null || true
  echo "    Ergänzungen des Dienstes mitgenommen: $from → $to"
}
# ---- User, data folder and files of the gateway (R32 E1b): old user name → layerholm-gateway, old database name → gateway.db, old key file → sync-key.json ----
# Which names count is told by the service file of the gateway in the program folder (User=): the new version names layerholm-gateway, the previous one the old name.
# gw_names_align sets data folder, user (same number, only the name changes: usermod -l) and the files in it accordingly, in both directions
# (update and rollback), with a copy of the file names in the log. The key copy of the app is called gateway-key.json (before: the old key copy name); the old one stays
# in place so the rollback finds it.
# gw_names_set <name>: set the variables for user, folder, settings file and key according to the names
gw_names_set() {
  GATEWAY_NAME="$1"
  GATEWAY_DIR="$ROOT_DIR/var/lib/$GATEWAY_NAME"
  GATEWAY_ENV_FILE="$GATEWAY_DIR/gateway.env"   # until R32 E1a: the old settings file name (gw_switch renames and leaves a copy)
  if [ "$GATEWAY_NAME" = "$GW_NAME_OLD" ]; then GATEWAY_KEY_FILE="$GATEWAY_DIR/$GW_KEY_OLD"; GATEWAY_APP_KEY="$DATA_DIR/$GW_APP_KEY_OLD"
  else GATEWAY_KEY_FILE="$GATEWAY_DIR/sync-key.json"; GATEWAY_APP_KEY="$DATA_DIR/gateway-key.json"; fi
}
# gw_name_present: name of the data folder that exists on this machine right now (only the old one there: the old one, otherwise the new one); so an update finds the settings
# of the running gateway before the new state is aligned
gw_name_present() {
  if [ -d "$ROOT_DIR/var/lib/$GW_NAME_OLD" ] && [ ! -e "$ROOT_DIR/var/lib/$GW_NAME_NEW" ]; then echo "$GW_NAME_OLD"; else echo "$GW_NAME_NEW"; fi
}
# gw_name_target: user name the gateway in the program folder expects (User= in its service file; without a file the new name)
gw_name_target() {
  local folder f u
  folder="$(gw_folder)"
  for f in "$APP_DIR/$folder/${GATEWAY_SERVICE:-layerholm-gateway}.service" "$APP_DIR/$folder/$GW_SERVICE_OLD.service"; do
    [ -f "$f" ] || continue
    u="$(sed -n 's/^User=//p' "$f" | head -n 1 | tr -d '\r ')"
    case "$u" in "$GW_NAME_NEW"|"$GW_NAME_OLD") echo "$u"; return 0 ;; esac
  done
  echo "$GW_NAME_NEW"
}
# gw_filenames <name>: the files in the gateway folder carry the names that belong to this name (only if the target name is missing; never a link)
gw_filenames() {
  local p new old from to
  for p in $GW_FILES; do
    new="${p%%:*}"; old="${p##*:}"
    if [ "$1" = "$GW_NAME_OLD" ]; then from="$new"; to="$old"; else from="$old"; to="$new"; fi
    [ -e "$GATEWAY_DIR/$from" ] && [ ! -L "$GATEWAY_DIR/$from" ] || continue
    if [ -e "$GATEWAY_DIR/$to" ] || [ -L "$GATEWAY_DIR/$to" ]; then echo "    Hinweis: $GATEWAY_DIR/$from und $to gibt es beide; es gilt $to, $from bleibt unberührt."; continue; fi
    mv "$GATEWAY_DIR/$from" "$GATEWAY_DIR/$to"
    echo "    Gast-Zugang: $from heißt jetzt $to"
    legacy_name_note "$from" "$to"
  done
}
# app_key_put <source> <target in the data folder>: copy a secret for the app. The folder belongs to the app: whatever it put at the target (a link, also
# one to a folder, a folder, a pipe) is removed, never followed; -T keeps install from writing INTO a folder that shows up there.
app_key_put() {
  if [ -L "$2" ] || { [ -e "$2" ] && [ ! -f "$2" ]; }; then echo "    WARNUNG: $2 war keine gewöhnliche Datei und wurde entfernt."; rm -rf -- "$2"; fi
  cmp -s "$1" "$2" 2>/dev/null || install -T -m 600 -o "$NAME" -g "$NAME" "$1" "$2"
}
# gw_key_line <new path> <old path> <suffix of the copy>: switch the path of the key copy in the settings file of the app (only the line with exactly the expected value; a copy stays)
gw_key_line() {
  local f="${ENV_FILE:-}"
  [ -f "$f" ] && [ ! -L "$f" ] && grep -qE "^(GATEWAY_KEY_FILE|PFORTE_SCHLUESSEL)=\"?$2\"?[[:space:]]*\$" "$f" || return 0
  [ -e "$f$3" ] || cp -p "$f" "$f$3"
  sed -i -E "s#^((GATEWAY_KEY_FILE|PFORTE_SCHLUESSEL)=\"?)$2(\"?)[[:space:]]*\$#\\1$1\\3#" "$f"
  echo "    Hinweis: In $f zeigt GATEWAY_KEY_FILE jetzt auf $1 (Kopie: $f$3)."
}
# gw_names_align: align data folder, user, files and the key copy of the app with the gateway in the program folder (can be called repeatedly)
gw_names_align() {
  local target old lib="$ROOT_DIR/var/lib" copy
  [ -n "$(gw_folder)" ] || return 0
  # only the default folders: an own path (GATEWAY_DIR set by hand, practice environment) stays as it is
  case "${GATEWAY_DIR:-}" in ""|"$ROOT_DIR/var/lib/$GW_NAME_NEW"|"$ROOT_DIR/var/lib/$GW_NAME_OLD") ;; *) return 0 ;; esac
  target="$(gw_name_target)"
  old="$GW_NAME_OLD"; [ "$target" = "$GW_NAME_OLD" ] && old="$GW_NAME_NEW"
  if [ -d "$lib/$old" ] && [ ! -L "$lib/$old" ] && [ ! -e "$lib/$target" ] && [ ! -L "$lib/$target" ]; then
    gw_stop
    mv "$lib/$old" "$lib/$target"
    echo "    Datenordner des Gast-Zugangs: $lib/$old heißt jetzt $lib/$target"
    legacy_name_note "$lib/$old" "$lib/$target"
  elif [ -d "$lib/$old" ] && [ -d "$lib/$target" ]; then
    echo "    Hinweis: $lib/$old und $lib/$target gibt es beide; es gilt $lib/$target, $lib/$old bleibt unberührt (von Hand prüfen)."
  fi
  if id "$old" >/dev/null 2>&1 && ! id "$target" >/dev/null 2>&1; then
    gw_stop
    usermod -l "$target" "$old" && { groupmod -n "$target" "$old" 2>/dev/null || true; }
    echo "    Benutzer des Gast-Zugangs: $old heißt jetzt $target (gleiche Nummer, die Dateien behalten ihren Besitzer)"
    legacy_name_note "$old (Benutzer)" "$target"
  fi
  gw_names_set "$target"
  [ -d "$GATEWAY_DIR" ] || return 0
  gw_filenames "$target"
  # key copy of the app under the name that fits this state (the other one stays for the rollback)
  if [ "$target" = "$GW_NAME_OLD" ]; then copy="$DATA_DIR/gateway-key.json"; else copy="$DATA_DIR/$GW_APP_KEY_OLD"; fi
  if [ -f "$GATEWAY_KEY_FILE" ] && [ ! -L "$GATEWAY_KEY_FILE" ] && [ -d "$DATA_DIR" ]; then
    app_key_put "$GATEWAY_KEY_FILE" "$GATEWAY_APP_KEY" || return 0   # without the copy the settings keep the path they have
    if [ "$target" = "$GW_NAME_OLD" ]; then gw_key_line "$GATEWAY_APP_KEY" "$copy" "$SFX_ROLLBACK"; else gw_key_line "$GATEWAY_APP_KEY" "$copy" "$SFX_RENAME"; fi
  fi
  return 0
}
# gw_switch: align service and settings file with the gateway folder (gateway/ → new names, old folder name → old names). Can run repeatedly without harm.
GW_WAS_ON=0
gw_switch() {
  local folder env old
  folder="$(gw_folder)"; [ -n "$folder" ] || return 0
  gw_names_align
  env="${GATEWAY_ENV_FILE:-}"; [ -n "$env" ] || return 0
  old="${env%/*}/$GW_ENV_OLD"
  if [ "$folder" = gateway ]; then
    gw_service_remove "$GW_SERVICE_OLD" "$SFX_RENAME"
    gw_dropins_carry "$GW_SERVICE_OLD" "${GATEWAY_SERVICE:-layerholm-gateway}"
    if [ -f "$old" ] && [ ! -L "$old" ] && [ ! -e "$env" ] && [ ! -L "$env" ]; then
      [ -e "$old$SFX_RENAME" ] || cp -p "$old" "$old$SFX_RENAME"
      mv "$old" "$env"
      echo "    Hinweis: Die Einstellungsdatei $GW_ENV_OLD heißt jetzt gateway.env (Kopie der alten: $old$SFX_RENAME)."
      legacy_name_note "$GW_ENV_OLD" gateway.env
    fi
  else
    gw_service_remove "${GATEWAY_SERVICE:-layerholm-gateway}" "$SFX_ROLLBACK"
    gw_dropins_carry "${GATEWAY_SERVICE:-layerholm-gateway}" "$GW_SERVICE_OLD"
    if [ -f "$env" ] && [ ! -L "$env" ] && [ ! -e "$old" ] && [ ! -L "$old" ]; then
      [ -e "$env$SFX_ROLLBACK" ] || cp -p "$env" "$env$SFX_ROLLBACK"
      mv "$env" "$old"
      echo "    Hinweis: Die Einstellungsdatei gateway.env heißt für die vorige Fassung wieder $GW_ENV_OLD (Kopie: $env$SFX_ROLLBACK)."
    fi
  fi
  return 0
}
# An update counts as successful only when the new version really runs (service active, /health answers). Otherwise the
# script brings the previous version back, starts it, reports the error and ends with return value 1. The previous version (.old) is
# deleted only when the new one is healthy; after that it stays as the previous-version folder (for  bash install.sh --rollback).
# Switch off the pre-check: NO_PROBE=1.  Change the wait time after the start: PROBE_SECONDS=120.
# The folders used to be called by their old names (now shared and ai). Both spellings are in the list: an update from an
# older version puts its old-named folders to the old-version folder, the rollback (--rollback, rolling back, rest of an update) brings them back.
# counter_name gives the other name of a folder, so that after a rollback the folders of the discarded version do not stay behind.
SWAP_ITEMS="server.js package.json public lib shared legacy gemeinsam ai ki LICENSE THIRD-PARTY.md CHANGELOG.md VERSION scale-kit $GW_FOLDER_OLD gateway"
NO_VERSION_FILE="ohne Versionsdatei"
OLD_PRINT_DIR="$(alias_old dir printfiles)"   # old folder names of the data folder (table, kind dir); empty without the table
OLD_LIB_DIR="$(alias_old dir library)"
counter_name() { local o; o="$(alias_old counter "$1")"; if [ -n "$o" ]; then echo "$o"; else o="$(alias_new counter "$1")"; [ "$o" = "$1" ] || echo "$o"; fi; return 0; }
# old_restore <part>: $OLD_DIR/<part> to its place in $APP_DIR; what is there (also under the other name of the folder) is removed
old_restore() {
  local g; g="$(counter_name "$1")"
  rm -rf "${APP_DIR:?}/$1"; [ -z "$g" ] || rm -rf "${APP_DIR:?}/$g"
  mv "$OLD_DIR/$1" "$APP_DIR/"
}
NEW_DIR="$APP_DIR.new"; OLD_DIR="$APP_DIR.old"; PREVIOUS_DIR="$APP_DIR.previous"
PROBE_SECONDS="${PROBE_SECONDS:-60}"
NO_PROBE="${NO_PROBE:-0}"
STABLE_SECONDS="${STABLE_SECONDS:-30}"   # so long the new version must keep running without a crash after the first "healthy" (D2, bt2d2-02)
FAILED_DIR="$APP_DIR.failed"   # the discarded version of a rolled-back update (for troubleshooting, D2, j2d2-9)
UNIT_FILE="${UNIT_FILE:-${ROOT_DIR:-}/etc/systemd/system/$NAME.service}"
UNIT_OLD="$APP_DIR.service.old"   # service file before the update, put back when rolling back (D2, j2d2-9)
UPDATE_LOG="${UPDATE_LOG:-${ROOT_DIR:-}/var/log/layerholm-update-fehler.log}"
UPDATE_RUNNING=0

# swap_new_out: the update writes the list of its parts into <.old>/.moved once ALL old parts are there. From then on whatever carries one of these names
# in the program folder is the new version, also a part the old one does not have (a renamed or new folder): it goes to .failed. Call it before
# anything comes back from .old; the mark goes first, so that an abort in between never takes a part that is back already for a new one (bt13-2).
swap_new_out() {
  local part list
  [ -f "$OLD_DIR/.moved" ] || return 0
  list="$(cat "$OLD_DIR/.moved")"
  rm -rf "${FAILED_DIR:?}"; mkdir -p "$FAILED_DIR"
  for part in $list; do
    if [ -e "$APP_DIR/$part" ]; then mv "$APP_DIR/$part" "$FAILED_DIR/" 2>/dev/null || rm -rf "${APP_DIR:?}/$part"; fi
  done
  rm -f "$OLD_DIR/.moved"
}
# data_owner_back: what root created in the data folder on the way back (converted files, restored data) belongs to the app again, as after every
# installation (chown -R does not follow links) (bt13-4)
data_owner_back() { chown -R "$NAME:$NAME" "$DATA_DIR" 2>/dev/null || true; }

# ---- Aborts (SSH connection gone, HUP, TERM, closed output, full disk) ----
# From the first stop of a service on, the script either reaches the new version or puts the old one back. Three things could cut that short: a signal,
# a line that fails under "set -e" (also an echo into a closed pipe) and a child that writes into that pipe.
RUN_LOG="${RUN_LOG:-${UPDATE_LOG%/*}/layerholm-install.log}"   # copy of the output of that part (root only)
UNDO=""          # what an abort has to put back before the start check: "start" (only the services) or "swap" (also the program files)
GATEWAY_RAN=0    # the gateway was running before this script stopped it
OUTPUT_PID=""
# output_safe: from here on every line goes through tee. It ignores the signals, keeps RUN_LOG and goes on when the screen is gone, so neither the script
# nor anything it starts ever writes into a closed pipe.
output_safe() {
  [ -z "$OUTPUT_PID" ] || return 0
  { : >&1; } 2>/dev/null || exec >/dev/null
  { : >&2; } 2>/dev/null || exec 2>&1
  local log="$RUN_LOG"
  ( umask 077; mkdir -p "${log%/*}" && : >> "$log" && chmod 600 "$log" ) 2>/dev/null || log=/dev/null
  if [ "$log" != /dev/null ] && [ "$(wc -c < "$log")" -gt 1048576 ]; then : > "$log"; fi
  trap '' HUP INT TERM PIPE
  exec > >(exec tee -a "$log" 2>/dev/null) 2>&1
  OUTPUT_PID=$!
  trap - HUP INT TERM PIPE
}
# output_close: let tee finish before the script ends (a container shell would cut off the last lines); waits 5 s at most
output_close() {
  [ -n "$OUTPUT_PID" ] || return 0
  exec >&- 2>&-
  local i
  for i in $(seq 1 50); do kill -0 "$OUTPUT_PID" 2>/dev/null || break; sleep 0.1; done
}
# recovery_begin: putting back (or finishing a removal) runs to its end: no signal, no lost output and no failing line may stop it
recovery_begin() {
  output_safe
  trap '' HUP INT TERM PIPE
  set +e
}
# change_begin <start|swap>: call it before the first stop of a service
change_begin() {
  output_safe
  UNDO="$1"
  trap end_check EXIT
  trap abort_rollback HUP INT TERM
}
# undo_change: the script stopped the service (and perhaps moved program parts aside) and did not reach the new version: put back what was running
undo_change() {
  local undo="$UNDO"
  UNDO=""
  if [ "$undo" = swap ]; then
    echo "FEHLER beim Austausch der Programmdateien. Die bisherige Fassung wird zurückgeholt und gestartet."
    swap_new_out
    for PART in $SWAP_ITEMS; do if [ -e "$OLD_DIR/$PART" ]; then old_restore "$PART"; fi; done
    previous_hand_back
  fi
  systemctl start "$NAME" 2>/dev/null || true
  if [ "$GATEWAY_RAN" = 1 ]; then systemctl start "$(gw_service)" 2>/dev/null || true; fi
}
# ---- End aborts ----

# ---- Folder names next to the program folder ----
# Older versions of this script used other suffixes for the folders above (table legacy, kind dir-suffix). This script reads them and never
# writes them, with one exception: when a version that comes with such an older script is put back, its previous version gets the old name again.
# folder_old_name <new path>: the path an older script used for it (empty without a row in the table)
folder_old_name() {
  local s
  s="$(alias_old dir-suffix "${1#"$APP_DIR"}")"
  if [ -n "$s" ]; then printf '%s\n' "$APP_DIR$s"; fi
  return 0
}
# english_folders: does the version in the program folder come with a script that knows the folder names above?
english_folders() { [ -f "$APP_DIR/shared/install-folders.txt" ]; }
# folder_names_adopt: before an update, give what an older script left its current name. This script never writes the old names, so one that
# exists is newer than what carries the current name.
folder_names_adopt() {
  local new old
  # an older script updated after an interrupted update of this one: that leftover is older than its previous version
  old="$(folder_old_name "$OLD_DIR")"
  if [ -d "$(folder_old_name "$PREVIOUS_DIR")" ] && [ ! -e "$old" ] && [ -n "$(ls -A "$OLD_DIR" 2>/dev/null)" ]; then
    rm -rf "${FAILED_DIR:?}"; mv "$OLD_DIR" "$FAILED_DIR"
  fi
  for new in "$OLD_DIR" "$PREVIOUS_DIR" "$FAILED_DIR" "$UNIT_OLD"; do
    old="$(folder_old_name "$new")"
    [ -n "$old" ] && [ -e "$old" ] || continue
    if [ -d "$old" ] && [ -z "$(ls -A "$old")" ]; then rmdir "$old"; continue; fi
    rm -rf "${new:?}"; mv "$old" "$new"
    echo "    Hinweis: $old heißt jetzt $new."
  done
  old="$(folder_old_name "$NEW_DIR")"
  [ -z "$old" ] || rm -rf "$old"
}
# previous_found: the folder that holds the previous version right now (the old name counts if it is there, see folder_names_adopt)
previous_found() {
  local old
  old="$(folder_old_name "$PREVIOUS_DIR")"
  if [ -n "$old" ] && [ -n "$(ls -A "$old" 2>/dev/null)" ]; then echo "$old"; else echo "$PREVIOUS_DIR"; fi
}
# previous_home: the name for the previous version folder; the version in the program folder decides which script will look for it
previous_home() {
  local old
  old="$(folder_old_name "$PREVIOUS_DIR")"
  if [ -n "$old" ] && ! english_folders; then echo "$old"; else echo "$PREVIOUS_DIR"; fi
}
# previous_hand_back: an update did not go through and an older version is in place again: its script looks under the old name
previous_hand_back() {
  local home
  home="$(previous_home)"
  [ "$home" != "$PREVIOUS_DIR" ] && [ -n "$(ls -A "$PREVIOUS_DIR" 2>/dev/null)" ] || return 0
  rm -rf "${home:?}"; mv "$PREVIOUS_DIR" "$home"
}
# ---- End folder names ----

# healthy <port> <seconds>: service active and /health returns 200, without interruption for another STABLE_SECONDS (30 s) after the
# first hit. A crash in that time (new restart according to NRestarts, /health drops out) counts as not healthy – so
# the check also catches a version that crashes only seconds after the start (D2, bt2d2-02). <seconds> applies to the
# wait for the first hit.
healthy() {
  local port="$1" deadline=$((SECONDS + $2)) since="" n0 n probed=""
  n0="$(systemctl show -p NRestarts --value "$NAME" 2>/dev/null || true)"; case "$n0" in ''|*[!0-9]*) n0=0 ;; esac
  while [ "$SECONDS" -lt "$deadline" ] || [ -n "$since" ] || [ -z "$probed" ]; do
    probed=1
    n="$(systemctl show -p NRestarts --value "$NAME" 2>/dev/null || true)"; case "$n" in ''|*[!0-9]*) n=0 ;; esac
    if [ "$n" -gt "$n0" ]; then return 1; fi
    if systemctl is-active --quiet "$NAME" && curl -g -fsS -m 2 -o /dev/null "http://${HEALTH_HOST:-127.0.0.1}:$port/health" 2>/dev/null; then
      if [ -z "$since" ]; then since=$SECONDS; fi
      if [ $((SECONDS - since)) -ge "$STABLE_SECONDS" ]; then return 0; fi
      sleep 2
    else
      if [ -n "$since" ]; then return 1; fi
      sleep 1
    fi
  done
  return 1
}

# env_value <name>: value from the settings file as systemd reads it: the last entry counts, line-end CR, white space and
# surrounding quotes are dropped (D3, bt3d3-04)
env_value() {
  local w cr
  cr="$(printf '\r')"
  w="$(grep -E "^[[:space:]]*$1=" "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- || true)"
  w="${w%"$cr"}"
  w="${w#"${w%%[![:space:]]*}"}"; w="${w%"${w##*[![:space:]]}"}"
  case "$w" in
    \"*\") w="${w#\"}"; w="${w%\"}" ;;
    \'*\') w="${w#\'}"; w="${w%\'}" ;;
  esac
  printf '%s' "$w"
}

# healthy_target_read: port and address for the check from the settings file (HOST=<IP> → not 127.0.0.1; D2, j2d2-10).
# IPv6 addresses go in square brackets (HOST=::1 → [::1]); an unreadable port falls back to 3000 (D3, bt3d3-04).
healthy_target_read() {
  HEALTH_PORT="$(env_value PORT)"
  case "$HEALTH_PORT" in ""|*[!0-9]*) HEALTH_PORT=3000 ;; esac
  HEALTH_HOST="$(env_value HOST)"
  case "$HEALTH_HOST" in
    ""|0.0.0.0|::|"[::]") HEALTH_HOST=127.0.0.1 ;;
    [*) ;;
    *:*) HEALTH_HOST="[$HEALTH_HOST]" ;;
  esac
}

# same_version <folder A> <folder B>: 0 if all program parts (SWAP_ITEMS) are the same in both folders (D2, bt2d2-01)
same_version() {
  local t
  for t in $SWAP_ITEMS; do
    if [ -e "$1/$t" ] || [ -e "$2/$t" ]; then diff -rq "$1/$t" "$2/$t" >/dev/null 2>&1 || return 1; fi
  done
  return 0
}

# probe_run <practice folder> <command …>: start a new version for the pre-check as the app user, on the folder "data" inside the practice folder
# (the log next to it stays with root). The files come from the package and have not run yet, so they do not get root. Without the user or
# runuser (never on Debian) the command runs as before. It replaces the calling subshell, so its process id is the one to stop.
probe_run() {
  local dir="$1"; shift
  mkdir -p "$dir/data"
  if id "$NAME" >/dev/null 2>&1 && command -v runuser >/dev/null 2>&1; then
    chmod 711 "$dir"; chown -R "$NAME" "$dir/data"
    exec runuser -u "$NAME" -- "$@"
  fi
  exec "$@"
}

# preflight <folder of the new version>: starts it briefly with an empty database on a free port while the current one is
# still running. Catches missing modules, syntax errors, wrong Node version. Return value 0 = healthy.
preflight() {
  if [ "$NO_PROBE" = "1" ]; then return 0; fi
  local dir pid port ok=1
  dir="$(mktemp -d)"
  port="$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
  ( cd "$1" && DATA_DIR="$dir/data" PORT="$port" HOST=127.0.0.1 NO_BOT=1 PYTHONDONTWRITEBYTECODE=1 \
      probe_run "$dir" node --disable-warning=ExperimentalWarning server.js >"$dir/log" 2>&1 ) &
  pid=$!
  for _ in $(seq 1 30); do
    if curl -fsS -m 2 -o /dev/null "http://127.0.0.1:$port/health" 2>/dev/null; then ok=0; break; fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  if [ "$ok" != 0 ]; then tail -n 15 "$dir/log" 2>/dev/null || true; fi
  rm -rf "$dir"
  return "$ok"
}

# failure_snapshot_save: print the last lines of the service log and put them into UPDATE_LOG (D2, j2d2-9)
failure_snapshot_save() {
  if ! command -v journalctl >/dev/null 2>&1; then return 0; fi
  { echo "== $(date '+%F %T') Update fehlgeschlagen (neue Fassung: $(cat "$APP_DIR/VERSION" 2>/dev/null || echo "$NO_VERSION_FILE"))"
    journalctl -u "$NAME" -n 40 --no-pager 2>&1 || true; } | tee -a "$UPDATE_LOG" 2>/dev/null || true
}

# ---- Rollback and the new names (check run 12) ----
# A previous version without lib/db/names-migration.js does not know the new names of the database, the folders and the environment variables. If it runs
# on the moved data, it silently switches off the encryption of the backups and deletes gateway guests. So the rollback plays back
# the state from before the update (lib/db/names-rollback.js; the running database stays as backups/<rollback copy>….db),
# renames the folders back and restores the old names in the settings files.
# names_back_check <previous version>: print a warning. Return 0 = playing back is needed, 1 = nothing needed, 2 = needed but not possible
# names_tool <mode> <previous version> [more switches]: calls names-rollback.js. Mode: check, yes or auto. The tool of an older version knows only
# the old switch names of --previous, --check and --yes (R32 E1c-b: now --previous, --check, --yes); the rollback must be able to run it too, so the file is read.
names_tool() {
  local mode="$1" previous="$2" tool="$APP_DIR/lib/db/names-rollback.js" flag_previous=--previous old_flag
  shift 2
  if grep -q -e '--previous' "$tool" 2>/dev/null; then mode="--$mode"
  else
    # the older tool knows the old switch names; they come from the table (kind flag)
    old_flag="$(alias_old flag --previous)"; [ -z "$old_flag" ] || flag_previous="$old_flag"
    old_flag="$(alias_old flag "--$mode")"; if [ -n "$old_flag" ]; then mode="$old_flag"; else mode="--$mode"; fi
  fi
  node --disable-warning=ExperimentalWarning "$tool" --data "$DATA_DIR" $flag_previous "$previous" "$mode" "$@"
}
names_back_check() {
  local rc=0
  [ -f "$APP_DIR/lib/db/names-rollback.js" ] || return 1
  names_tool check "$1" || rc=$?
  case "$rc" in 0) return 0 ;; 3) return 1 ;; *) return 2 ;; esac
}
# names_back_run <previous version>: play back the state from before the update, rename folders back (asks at the terminal for the backup password)
names_back_run() {
  local no_prompt_arg=""
  [ -t 0 ] || no_prompt_arg="--no-prompt"   # explicit switch: never ask without a terminal (the tool must not guess from isTTY)
  names_tool yes "$1" --no-warning $no_prompt_arg
}
# values_back <previous version>: if the previous version knows the table names but not the English values of the database (state of 15.12.2026), the tool puts
# the stored values back in place (one transaction, backup first, nothing is lost). It decides itself; if there is nothing to do, return 0.
values_back() {
  [ -f "$APP_DIR/lib/db/names-rollback.js" ] || return 0
  node --disable-warning=ExperimentalWarning "$APP_DIR/lib/db/names-rollback.js" --data "$DATA_DIR" --previous "$1" --values-back
}
# gateway_names_back <previous version>: the gateway database carries schema 6 (English names). If the previous gateway does not know it, the NEW code
# (gateway/server.js --names-back-for, as the gateway user) puts it back to schema 5 in place: one transaction, all data stays. The gateway is
# stopped before (roll_back and restore_previous start it afterwards). Return 0: done or nothing needed, 1: error (the file is unchanged then).
gateway_names_back() {
  local prev="" dir
  [ -f "$APP_DIR/gateway/legacy/db-names.js" ] || return 0   # the running program folder has no rollback (old or no gateway): it did not switch anything either
  for dir in gateway "$GW_FOLDER_OLD"; do if [ -f "$1/$dir/server.js" ]; then prev="$1/$dir"; break; fi; done
  [ -n "$prev" ] || return 0   # the previous version has no gateway
  [ -f "$GATEWAY_DIR/gateway.db" ] || return 0   # no database with the new name: nothing to switch
  gw_stop
  as_gateway node --disable-warning=ExperimentalWarning "$APP_DIR/gateway/server.js" --names-back-for "$prev"
}
# env_file_back <file>: put new names in a settings file back to the old ones (counterpart of env_file_rewrite). The value stays.
# If the old name is already there, the line stays. Before that a copy <file>.<rollback copy suffix> is made once. Links are never touched.
env_file_back() {
  local f="${1:-}" old new scope names tsv="${LEGACY_TSV:-}" changed=0
  [ -f "$tsv" ] || tsv="$APP_DIR/shared/legacy-env.tsv"
  [ -f "$tsv" ] || tsv="$APP_DIR/gemeinsam/legacy-env.tsv"   # after the rollback the previous version still has the old folder name
  [ -n "$f" ] && [ -f "$f" ] && [ ! -L "$f" ] && [ -f "$tsv" ] || return 0
  names=" $(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z0-9_]+)[[:space:]]*=.*/\2/p' "$f" | tr '\n' ' ' || true)"   # see env_file_rewrite
  while IFS=$'\t' read -r old new scope || [ -n "$old" ]; do
    case "$old" in ''|'#'*) continue ;; esac
    case "$new" in *[!A-Za-z0-9_]*) ;; *) case "$names" in *" $new "*) ;; *) continue ;; esac ;; esac
    grep -qE "^[[:space:]]*(export[[:space:]]+)?$new[[:space:]]*=" "$f" || continue
    grep -qE "^[[:space:]]*(export[[:space:]]+)?$old[[:space:]]*=" "$f" && continue
    [ -e "$f$SFX_ROLLBACK" ] || cp -p "$f" "$f$SFX_ROLLBACK"
    sed -E -i "s/^([[:space:]]*(export[[:space:]]+)?)$new([[:space:]]*=)/\1$old\3/" "$f"
    echo "    Hinweis: In $f heißt $new wieder $old (Wert unverändert)."; changed=1
    names=" $(sed -nE 's/^[[:space:]]*(export[[:space:]]+)?([A-Za-z0-9_]+)[[:space:]]*=.*/\2/p' "$f" | tr '\n' ' ' || true)"
  done < "$tsv"
  [ "$changed" = 1 ] && echo "    Kopie der Datei vor dem Rückweg: $f$SFX_ROLLBACK"
  return 0
}
# data_paths_back: paths of the folders in the settings file and the Samba share point to the old folder names again
data_paths_back() {
  local smb="${SMB_CONF:-}"
  [ -n "$OLD_PRINT_DIR" ] && [ -n "$OLD_LIB_DIR" ] || return 0
  if [ -f "${ENV_FILE:-}" ] && [ ! -L "$ENV_FILE" ]; then
    sed -i -e "s#^\(PRINTFILES_DIR=\)\(\"\?\)$DATA_DIR/printfiles\(\"\?\)\$#\1\2$DATA_DIR/$OLD_PRINT_DIR\3#" \
      -e "s#^\(LIBRARY_DIR=\)\(\"\?\)$DATA_DIR/library\(\"\?\)\$#\1\2$DATA_DIR/$OLD_LIB_DIR\3#" "$ENV_FILE" || true
  fi
  if [ -f "$smb" ] && grep -q "^[[:space:]]*path = $DATA_DIR/printfiles[[:space:]]*\$" "$smb" && [ -d "$DATA_DIR/$OLD_PRINT_DIR" ]; then
    [ -e "$smb$SFX_ROLLBACK" ] || cp -p "$smb" "$smb$SFX_ROLLBACK"
    sed -i "s#^\([[:space:]]*path = \)$DATA_DIR/printfiles\([[:space:]]*\)\$#\1$DATA_DIR/$OLD_PRINT_DIR\2#" "$smb"
    echo "    Samba: Pfad der Freigabe steht wieder auf $DATA_DIR/$OLD_PRINT_DIR"
    systemctl restart smbd 2>/dev/null || true
  fi
}
# names_folder_back <previous version>: the database needs no playing back (it still carries the old names), but the folders may already
# be renamed (update got as far as the rename, then aborted, f12d3-1): they get their old names back
names_folder_back() {
  [ -f "$APP_DIR/lib/db/names-rollback.js" ] || return 0
  names_tool auto "$1" --no-warning || true
}
# names_back_auto <previous version>: rolling back after a failed update. Without asking (the data since the update is only seconds old).
# If playing back does not work (encrypted copy, no password), everything stops: return 1, so the previous version does not
# moved database starts.
names_back_auto() {
  local rc=0
  if ! gateway_names_back "$1"; then
    echo "FEHLER: Die Datenbank des Gast-Zugangs ließ sich nicht auf das alte Schema zurückstellen (Meldung oben); die Datei ist unverändert. Die vorige Fassung wird NICHT gestartet."
    return 1
  fi
  names_back_check "$1" || rc=$?
  if [ "$rc" = 1 ]; then
    names_folder_back "$1"
    if values_back "$1"; then return 0; fi
    echo "FEHLER: Die gespeicherten Werte der Datenbank ließen sich nicht zurücksetzen (Meldung oben); die Datenbank ist unverändert. Die vorige Fassung wird NICHT gestartet."
    return 1
  fi
  [ "$rc" = 0 ] && names_back_run "$1" && return 0
  echo "FEHLER: Die vorige Fassung braucht die Datenbank von vor dem Update, sie lässt sich aber nicht zurückspielen (Meldung oben, meist fehlt das Passwort der Sicherungen)."
  echo "        Die vorige Fassung wird NICHT gestartet, damit sie auf der umgezogenen Datenbank keine Gäste löscht und die Verschlüsselung nicht abschaltet."
  echo "        Die neue Fassung bleibt installiert. Behebe ihren Fehler (journalctl -u $NAME -n 50), spiele eine Sicherung des Rechners"
  echo "        zurück (unter Proxmox das Proxmox-Backup) oder gehe mit dem Passwort der Sicherungen zur vorigen Fassung zurück:"
  echo "          LAYERHOLM_BACKUP_PASSWORD='<Passwort>' bash layerholm/install.sh --rollback --yes"
  return 1
}

# unit_paths_carry: the data folder may have changed since the previous service file was written; then the one put back takes the write paths
# of the current file, otherwise the previous version could not write
unit_paths_carry() {
  local now work
  grep -q "^ReadWritePaths=-$DATA_DIR " "$UNIT_OLD" 2>/dev/null && return 0
  now="$(grep -m 1 "^ReadWritePaths=-$DATA_DIR " "$UNIT_FILE" 2>/dev/null)" || return 0
  work="$(mktemp)"
  if L_LINE="$now" awk '/^ReadWritePaths=/ { print ENVIRON["L_LINE"]; next } { print }' "$UNIT_OLD" > "$work"; then cat "$work" > "$UNIT_OLD"; fi
  rm -f "$work"
}
# roll_back: stop the service, move the new version to the failed-update folder (do not delete), put back the current one from .old and the
# old service file, start the service. Shared for the error case in after_start and for abort signals (D2, a2bd2-8).
roll_back() {
  recovery_begin
  if command -v data_dir_adopt >/dev/null 2>&1; then data_dir_adopt; fi   # the way back uses the data folder of the settings file
  # n12d3-1: decide about the gateway NOW, while the settings file still has the names of the new version; after env_file_back the new name
  # is gone and a lookup may come back empty (the old name is only found through the name table, which can be swapped away with the program files)
  GATEWAY_WANTED=0
  if [ -n "$(gw_folder)" ] && command -v gateway_on >/dev/null 2>&1 && gateway_on "$(gateway_value GATEWAY_ENABLED)"; then GATEWAY_WANTED=1; fi
  systemctl stop "$NAME" 2>/dev/null || true
  if ! names_back_auto "$OLD_DIR"; then
    systemctl start "$NAME" 2>/dev/null || true
    if [ "$GATEWAY_WANTED" = 1 ]; then systemctl start "$(gw_service)" 2>/dev/null || true; fi   # gateway_names_back stopped it
    trap - EXIT; UPDATE_RUNNING=0
    output_close
    exit 1
  fi
  # bt12d3-3: the previous version reads the old names (same rule as in restore_previous): settings files and paths go back before the swap,
  # while the new version still carries the name table
  if [ ! -f "$OLD_DIR/lib/db/names-migration.js" ]; then
    env_file_back "${ENV_FILE:-}"; env_file_back "${GATEWAY_ENV_FILE:-}"; data_paths_back
  fi
  rm -rf "${FAILED_DIR:?}"; mkdir -p "$FAILED_DIR"
  for PART in $SWAP_ITEMS; do
    if [ -e "$APP_DIR/$PART" ]; then mv "$APP_DIR/$PART" "$FAILED_DIR/" 2>/dev/null || rm -rf "${APP_DIR:?}/$PART"; fi
  done
  rm -f "$OLD_DIR/.moved"   # before the first part comes back, see swap_new_out
  for PART in $SWAP_ITEMS; do
    if [ -e "$OLD_DIR/$PART" ]; then mv -T "$OLD_DIR/$PART" "$APP_DIR/$PART"; fi
  done
  # a part that did not move stays in .old (the next run fetches it); never delete the last good version
  local left=0
  for PART in $SWAP_ITEMS; do [ -e "$OLD_DIR/$PART" ] && left=1; done
  [ "$left" = 1 ] || rm -rf "$OLD_DIR"
  # n12d3b-4: the saved service file is a leftover once it is back in place; do not leave it behind
  # a rename needs no space on a full disk
  if [ -f "$UNIT_OLD" ]; then unit_paths_carry; mv -f "$UNIT_OLD" "$UNIT_FILE" 2>/dev/null; systemctl daemon-reload 2>/dev/null || true; fi
  if command -v gateway_app_data >/dev/null 2>&1 && [ -n "${GATEWAY_ENV_FILE:-}" ]; then gateway_app_data || true; fi
  data_owner_back
  systemctl restart "$NAME" 2>/dev/null || true
  # np-2: if the gateway is switched on, it is started (try-restart does not start a stopped service; the update may have stopped it)
  if [ -n "$(gw_folder)" ]; then
    # R32 E1a: service and settings file follow the restored program (old program: layerholm-pforte and pforte.env, new one: layerholm-gateway and gateway.env)
    gw_switch
    # n12d3-1: the service file of the restored gateway goes back too (same as restore_previous): the new one sets GATEWAY_DATA_DIR, the old gateway reads PFORTE_DATA_DIR
    command -v gateway_service_file >/dev/null 2>&1 && { gateway_service_file || true; }
    if [ "$GATEWAY_WANTED" = 1 ]; then
      systemctl enable "$(gw_service)" >/dev/null 2>&1 || true
      systemctl restart "$(gw_service)" 2>/dev/null || true
    else
      systemctl try-restart "$(gw_service)" 2>/dev/null || true
    fi
  fi
  previous_hand_back
}

# abort_rollback: signal (SSH connection gone, kill) while the update does not count as successful yet → previous version back
abort_rollback() {
  recovery_begin
  if [ "$UPDATE_RUNNING" = "1" ] && [ -n "$(ls -A "$OLD_DIR" 2>/dev/null)" ]; then
    echo "ABBRUCH während des Updates. Die bisherige Fassung wird zurückgeholt."
    roll_back
  elif [ -n "${UNDO:-}" ]; then undo_change
  fi
  UPDATE_RUNNING=0; UNDO=""   # otherwise end_check (EXIT) checks the same state once more
  exit 1
}

# end_check: EXIT handler from the swap of the program files on. If the script aborts before the new version is checked
# (Samba, apt, chown, service file …), the start check still applies: healthy → the new version stays, the current one becomes the previous one, the
# script ends with its error value; not healthy → rolled back as usual. Before, the trap started the new version unchecked
# (check run 10, D3, bt3d3-03).
end_check() {
  local rc=$?
  trap - EXIT
  if [ "$UPDATE_RUNNING" = "1" ]; then
    recovery_begin
    echo "FEHLER: Das Skript brach ab (Rückgabewert $rc), bevor die neue Fassung geprüft war. Sie wird jetzt gestartet und geprüft."
    healthy_target_read
    systemctl restart "$NAME" 2>/dev/null || true
    after_start "$HEALTH_PORT"
    echo "Die neue Fassung läuft; die Installation selbst ist aber nicht fertig durchgelaufen (Meldung oben, danach bash install.sh erneut)."
  elif [ -n "${UNDO:-}" ]; then
    recovery_begin
    undo_change
  fi
  output_close
  exit "$rc"
}

# after_start <port>: call it after "systemctl restart". Healthy → previous version to the previous-version folder (except for the same version, then
# the current previous version stays). Not healthy → swap the previous version back and start it; the script then ends with return value 1.
after_start() {
  local port="$1"
  if healthy "$port" "$PROBE_SECONDS"; then
    trap '' HUP TERM INT   # nothing may cut the move of the previous version in two
    UPDATE_RUNNING=0
    if [ -n "$(ls -A "$OLD_DIR" 2>/dev/null)" ]; then
      if [ -n "$(ls -A "$PREVIOUS_DIR" 2>/dev/null)" ] && same_version "$OLD_DIR" "$APP_DIR"; then
        echo "    Gleiche Fassung wie bisher: Die vorige Fassung (für --rollback) bleibt unverändert."
        rm -rf "$OLD_DIR"
      else
        rm -rf "${PREVIOUS_DIR:?}"; mv "$OLD_DIR" "$PREVIOUS_DIR"
      fi
    else rm -rf "$OLD_DIR"; fi
    rm -f "$UNIT_OLD"
    trap - HUP TERM INT
    return 0
  fi
  recovery_begin
  UPDATE_RUNNING=0
  echo "FEHLER: Die neue Fassung läuft nach ${PROBE_SECONDS} s nicht (oder stürzt innerhalb von ${STABLE_SECONDS} s nach dem Start ab)."
  failure_snapshot_save
  if [ -z "$(ls -A "$OLD_DIR" 2>/dev/null)" ]; then
    echo "Es gibt keine vorige Fassung zum Zurückholen (Erstinstallation)."
    trap - EXIT
    output_close
    exit 1
  fi
  echo "Die bisherige Fassung wird zurückgeholt. Die verworfene neue Fassung liegt zur Fehlersuche unter $FAILED_DIR."
  roll_back
  if healthy "$port" "$PROBE_SECONDS"; then
    echo "Die bisherige Fassung läuft wieder. Das Update ist NICHT eingespielt (Paket prüfen, ggf. neu herunterladen)."
  else
    echo "Auch die bisherige Fassung startet nicht. Dann liegt die Ursache eher in den Einstellungen (${ENV_FILE:-/etc/default/layerholm}), im Port oder im System als im Paket (journalctl -u $NAME -n 50)."
    # The app does not run in this case, so the interface (Settings > Backup) is not available (D3, bt3d3-11).
    DB_FILE="$DATA_DIR/layerholm.db"
    echo "Passt die Datenbank nicht zur bisherigen Fassung, geht sie von Hand auf den Stand vor dem Update zurück (neueste Sicherung aus $DATA_DIR/backups):"
    echo "  systemctl stop $NAME"
    echo "  rm -f $DB_FILE-wal $DB_FILE-shm"
    echo '  cp -p "$(ls -t '"$DATA_DIR"'/backups/before-update-*.db '"$DATA_DIR"'/backups/vorher-update-*.db 2>/dev/null | head -n 1)" '"$DB_FILE"
    echo "  chown $NAME:$NAME $DB_FILE"
    echo "  systemctl start $NAME"
  fi
  trap - EXIT
  output_close
  exit 1
}

# restore_previous <port> <yes>: swaps the running version for the previous one (bash install.sh --rollback [--yes]), without installing anything.
# If the previous version does not know the new names, the data state from before the update goes back too; that needs --yes (or YES=1), because everything
# since the update is lost (names_back_check prints the warning and the time).
restore_previous() {
  local port="${1:-3000}" tmp="$APP_DIR.swap" yes="${2:-0}" db_restore=0 old_names=0 rc=0 service found home
  # an update that was killed is still half done: the way back is the version in .old, not the one before it
  if [ -n "$(ls -A "$OLD_DIR" 2>/dev/null)" ]; then remnant_back "$port"; return 0; fi
  found="$(previous_found)"
  if [ -z "$(ls -A "$found" 2>/dev/null)" ]; then
    echo "FEHLER: Es liegt keine vorige Fassung unter $PREVIOUS_DIR (sie entsteht bei jedem erfolgreichen Update)."
    echo "Dann das alte Paket erneut mit  bash layerholm/install.sh  einspielen."
    exit 1
  fi
  [ -f "$found/lib/db/names-migration.js" ] || old_names=1  # same rule as names-rollback.js
  names_back_check "$found" || rc=$?
  if [ "$rc" = 2 ]; then echo "Es wurde nichts geändert."; exit 1; fi
  if [ "$rc" = 0 ]; then
    if [ "$yes" != 1 ] && [ "${YES:-0}" != 1 ]; then
      echo "Es wurde nichts geändert. Zum Zurückgehen mit dem alten Datenstand:  bash layerholm/install.sh --rollback --yes"
      exit 1
    fi
    db_restore=1
  fi
  # from here a started way back is finished (no signal stops it); if a line fails, the services are started again
  output_safe
  trap '' HUP INT TERM
  trap restore_restart EXIT
  # bk3-A: if the gateway ran before stopping, it is started again afterwards (try-restart does not start a stopped service)
  local gateway_ran=0
  if [ -n "$(gw_folder)" ] && systemctl is-active --quiet "$(gw_service)" 2>/dev/null; then gateway_ran=1; fi
  [ -n "$(gw_folder)" ] && gw_stop
  systemctl stop "$NAME" 2>/dev/null || true
  # Order: first the gateway (it switches itself when the new version starts), then the data state, then the values
  local data_fail=""
  gateway_names_back "$found" || data_fail="Die Datenbank des Gast-Zugangs ließ sich nicht auf das alte Schema zurückstellen"
  if [ -z "$data_fail" ] && [ "$db_restore" = 1 ]; then names_back_run "$found" || data_fail="Der alte Datenstand ließ sich nicht zurückspielen"; fi
  if [ -z "$data_fail" ]; then values_back "$found" || data_fail="Die gespeicherten Werte der Datenbank ließen sich nicht zurücksetzen"; fi
  if [ -n "$data_fail" ]; then
    echo "FEHLER: $data_fail (Meldung oben). Es wurde nichts geändert; die neue Fassung wird wieder gestartet."
    trap - EXIT
    systemctl start "$NAME" 2>/dev/null || true
    if [ "$gateway_ran" = 1 ]; then systemctl start "$(gw_service)" 2>/dev/null || true; fi
    exit 1
  fi
  if [ "$db_restore" != 1 ] && [ "$old_names" = 1 ]; then names_folder_back "$found"; fi
  # The previous version reads the old names (the table is still in the running version): put settings files (app and gateway) and paths back (bt12-7)
  if [ "$old_names" = 1 ]; then env_file_back "$ENV_FILE"; env_file_back "${GATEWAY_ENV_FILE:-}"; fi
  if [ "$db_restore" = 1 ]; then data_paths_back; fi
  rm -rf "${tmp:?}"; mkdir -p "$tmp"
  for PART in $SWAP_ITEMS; do if [ -e "$APP_DIR/$PART" ]; then mv "$APP_DIR/$PART" "$tmp/"; fi; done
  for PART in $SWAP_ITEMS; do if [ -e "$found/$PART" ]; then mv "$found/$PART" "$APP_DIR/"; fi; done
  home="$(previous_home)"
  rm -rf "${found:?}" "${PREVIOUS_DIR:?}" "${home:?}"; mv "$tmp" "$home"
  data_owner_back
  trap - EXIT
  systemctl restart "$NAME" 2>/dev/null || true
  if [ -n "$(gw_folder)" ]; then
    # Put back service, service file and settings file of the previous gateway (R32 E1a: old version = the old service and settings file names), then restart (bt11-9, a11c note)
    gw_switch
    command -v gateway_service_file >/dev/null 2>&1 && { gateway_service_file || true; }
    if [ "$gateway_ran" = 1 ]; then
      systemctl enable "$(gw_service)" >/dev/null 2>&1 || true
      systemctl restart "$(gw_service)" 2>/dev/null || true
    fi
  else
    for service in "${GATEWAY_SERVICE:-layerholm-gateway}" "$GW_SERVICE_OLD"; do
      if systemctl cat "$service" >/dev/null 2>&1; then
        echo "Hinweis: Die vorige Fassung hat keinen Gast-Zugang. Der Dienst $service wird angehalten und abgeschaltet; die Daten des Gast-Zugangs bleiben liegen."
        systemctl disable --now "$service" >/dev/null 2>&1 || true
      fi
    done
  fi
  if healthy "$port" "$PROBE_SECONDS"; then
    echo "Die vorige Fassung läuft wieder ($(cat "$APP_DIR/VERSION" 2>/dev/null || echo "$NO_VERSION_FILE"))."
    if [ "$db_restore" = 1 ]; then
      echo "Die Datenbank steht auf dem Stand von vor dem Update. Der Stand von eben liegt als vorher-rueckweg-….db in $DATA_DIR/backups (in der neuen Fassung zurückspielbar)."
      echo "Rechnungen, Zahlungen, Mahnungen und vergebene Nummern sowie seit dem Update eingeladene Gast-Konten wurden übernommen."
      echo "Löschfrist: Die vorige Fassung räumt \"vorher-rueckweg-….db\" und \"vorher-update-….db\" nicht selbst auf. Sie enthalten auch Daten von Gästen. Lösche sie nach 90 Tagen von Hand:"
      echo "  find $DATA_DIR/backups -maxdepth 1 \\( -name 'vorher-update-*' -o -name 'vorher-rueckweg-*' \\) -mtime +90 -delete"
      echo "Prüfe in der App: Einstellungen › Datensicherung & Export (Verschlüsselung) und Mehr › Status."
    else
      echo "Passt die Datenbank nicht dazu: Einstellungen › Datensicherung & Export › Stand vorher zurückspielen."
    fi
    # Check the gateway: a database with a newer schema keeps the previous gateway from starting (bt11-9)
    if [ -n "$(gw_folder)" ] && command -v gateway_on >/dev/null 2>&1 && gateway_on "$(gateway_value GATEWAY_ENABLED)"; then
      if gateway_healthy; then echo "Der Gast-Zugang läuft."; else echo "WARNUNG: Der Gast-Zugang läuft nach dem Rückweg nicht."; gateway_schema_hint; fi
    fi
  else
    echo "FEHLER: Die vorige Fassung läuft nicht (journalctl -u $NAME -n 50). Die Fassung davor liegt unter $home."
    exit 1
  fi
}
# remnant_back <port>: --rollback after an update that did not finish (killed, power cut): put back the version from .old, as the rollback of a failed
# update does; .previous stays for a further --rollback
remnant_back() {
  echo "==> Das letzte Update wurde nicht fertig. Zurück geht es auf die Fassung, die davor lief."
  output_safe
  trap '' HUP INT TERM
  trap restore_restart EXIT
  if [ -f "$OLD_DIR/.moved" ]; then
    roll_back
  else
    # the old parts were still being moved away: what is in the program folder is old as well, only the moved ones come back
    [ -n "$(gw_folder)" ] && gw_stop
    systemctl stop "$NAME" 2>/dev/null || true
    for PART in $SWAP_ITEMS; do if [ -e "$OLD_DIR/$PART" ]; then old_restore "$PART"; fi; done
    rm -rf "$OLD_DIR"
    previous_hand_back
    systemctl restart "$NAME" 2>/dev/null || true
    if [ -n "$(gw_folder)" ] && command -v gateway_on >/dev/null 2>&1 && gateway_on "$(gateway_value GATEWAY_ENABLED)"; then systemctl start "$(gw_service)" 2>/dev/null || true; fi
  fi
  trap - EXIT
  set -e
  if ! healthy "$1" "$PROBE_SECONDS"; then echo "FEHLER: Die Fassung läuft nicht (journalctl -u $NAME -n 50)."; output_close; exit 1; fi
  echo "Die Fassung von vor dem abgebrochenen Update läuft wieder ($(cat "$APP_DIR/VERSION" 2>/dev/null || echo "$NO_VERSION_FILE"))."
  if [ -n "$(ls -A "$PREVIOUS_DIR" 2>/dev/null)" ]; then echo "Noch eine Fassung zurück:  bash layerholm/install.sh --rollback"; fi
}
# restore_restart: EXIT handler of restore_previous while the services are stopped
restore_restart() {
  local rc=$?
  set +e
  trap - EXIT
  systemctl start "$NAME" 2>/dev/null || true
  if [ -n "$(gw_folder)" ]; then systemctl start "$(gw_service)" 2>/dev/null || true; fi
  output_close
  exit "$rc"
}
# stop_allowed: the update helper asks the app once more right before it is stopped (LAYERHOLM_BEFORE_STOP is set by the helper only).
# By hand nothing is asked. 1 = not now (a print runs or the app does not answer).
stop_allowed() { [ -z "${LAYERHOLM_BEFORE_STOP:-}" ] || "$LAYERHOLM_BEFORE_STOP" ready; }
# ---- End start check ------------------------------------------------------------------------------------------------------

# ---- Guest gateway (M5) ---------------------------------------------------------------------------------------------------------
# The gateway (gateway/ in the package, second Node process for guests) is set up with every installation and every update: own service
# layerholm-gateway (until R32 E1a the old name), own user, data folder 750, create the key and give it to the app, create gateway.env only the first time
# (afterwards missing entries are added, existing ones never changed). By default it is OFF (GATEWAY_ENABLED=0): WITH_GATEWAY=1 switches it on at the
# first setup, later GATEWAY_ENABLED=1 in gateway.env. Order at an update: the app is stopped, the gateway is swapped and
# started, then the app starts – so there is no time with an old gateway and a new app.
# NO_GATEWAY=1 sets up nothing.  WITH_CLAMD=1 installs clamav-daemon (instant scan of the gateway, calmly about 1 GB of memory, briefly up to 2 GB at the signature update).
NO_GATEWAY="${NO_GATEWAY:-0}"
WITH_GATEWAY="${WITH_GATEWAY:-0}"
WITH_CLAMD="${WITH_CLAMD:-0}"
gw_names_set "$(gw_name_present)"   # GATEWAY_DIR, GATEWAY_ENV_FILE (until R32 E1a the old name), GATEWAY_KEY_FILE and GATEWAY_APP_KEY depending on the names
GATEWAY_UNIT="${GATEWAY_UNIT:-$ROOT_DIR/etc/systemd/system/$GATEWAY_SERVICE.service}"
GATEWAY_PROBE_SECONDS="${GATEWAY_PROBE_SECONDS:-30}"
GATEWAY_ROLLED_BACK=0

# gateway_value <name>: last value in gateway.env (if only the old settings file exists, it is there; quotes and white space are dropped), empty if not set
gateway_value() {
  local w="" name line l file="$GATEWAY_ENV_FILE"
  [ -e "$file" ] || [ ! -e "${file%/*}/$GW_ENV_OLD" ] || file="${file%/*}/$GW_ENV_OLD"
  # the new name counts before the old one, even with an empty value (as in shared/legacy-env.js); old settings files still carry the old names
  for name in "$1" "$(legacy_old_name "$1")"; do
    [ -n "$name" ] || continue
    line=""
    # last matching line, all CRs dropped; builtins only (the old grep | tail | tr pipeline cost three processes per call)
    if [ -r "$file" ]; then
      while IFS= read -r l || [ -n "$l" ]; do
        if [[ $l =~ ^[[:space:]]*$name[[:space:]]*= ]]; then line="${l//$'\r'/}"; fi
      done < "$file"
    fi
    [ -n "$line" ] || continue
    w="${line#*=}"; break
  done
  w="${w#"${w%%[![:space:]]*}"}"; w="${w%"${w##*[![:space:]]}"}"
  case "$w" in \"*\") w="${w#\"}"; w="${w%\"}" ;; \'*\') w="${w#\'}"; w="${w%\'}" ;; esac
  printf '%s' "$w"
}

# host_valid <value>: empty or a host or address made of letters, digits, dot, colon and hyphen (a12b-4: the settings file belongs to the gateway,
# its value goes to curl and into the settings file, so let nothing else through). port_check <value>: the port or 3101 if it is not a number from 1 to 65535.
host_valid() { case "$1" in *[!A-Za-z0-9.:-]*) return 1 ;; esac; }
port_check() { case "$1" in ''|*[!0-9]*|0*) echo 3101; return 0 ;; esac; [ "${#1}" -le 5 ] && [ "$1" -le 65535 ] && echo "$1" || echo 3101; }

# gateway_append <file> <name> <value>: append an entry if there is no line for the name yet (never change, never overwrite)
gateway_append() {
  if [ -L "$1" ]; then echo "    WARNUNG: $1 ist ein Link, nichts eingetragen"; return 1; fi
  local old
  old="$(legacy_old_name "$2")"
  grep -qE "^[[:space:]]*($2${old:+|$old})[[:space:]]*=" "$1" 2>/dev/null || printf '%s=%s\n' "$2" "$3" >> "$1"
}

# ---- Settings that follow the data folder, the port and the sockets ----
# Entries written at the first run would otherwise keep naming a folder, port or socket that is not in use any more. The rule: an entry that
# still has the value this script writes (the default or the earlier data folder) moves along; an own value stays and a warning says what to do.
DATA_DIR_BEFORE=""
# data_dir_before: data folder the service file of the last run was written for (first write path, followed by its print folder); empty if unknown
data_dir_before() {
  local line first second
  line="$(sed -n 's/^ReadWritePaths=//p' "${UNIT_FILE:-}" 2>/dev/null | head -n 1)"
  first="${line%% *}"; second="${line#* }"; second="${second%% *}"
  first="${first#-}"; second="${second#-}"
  case "$second" in "$first"/*) printf '%s' "$first" ;; esac
}
# data_dir_former <folder>: the default data folder or the one of the last run, but not the current one
data_dir_former() { [ "$1" != "$DATA_DIR" ] && { [ "$1" = "${ROOT_DIR:-}/var/lib/layerholm" ] || [ "$1" = "${DATA_DIR_BEFORE:-}" ]; }; }

# env_line_set <file> <name> <value>: set the value of the lines NAME=… (appended if there is none). The file is written in place, so owner
# and rights stay; the work files of mktemp are readable for root only. A full disk brings the old content back. Never through a link.
env_line_set() {
  local work old rc=0
  [ -f "$1" ] && [ ! -L "$1" ] || return 1
  work="$(mktemp)"; old="$(mktemp)"; cat "$1" > "$old"
  L_NAME="$2" L_VALUE="$3" awk 'BEGIN { n = ENVIRON["L_NAME"]; line = n "=" ENVIRON["L_VALUE"] }
    $0 ~ "^[[:space:]]*" n "[[:space:]]*=" { print line; seen = 1; next } { print } END { if (!seen) print line }' "$old" > "$work" || rc=1
  if [ "$rc" = 0 ] && ! cat "$work" > "$1"; then cat "$old" > "$1"; rc=1; fi
  rm -f "$work" "$old"
  return "$rc"
}

# app_data_list <current list>: the data folders for the self test: own entries stay, the current folder is in it, former ones that are gone leave
app_data_list() {
  local entry list="" found=0 entries=()
  IFS=';' read -ra entries <<< "$1"
  for entry in "${entries[@]+"${entries[@]}"}"; do
    entry="${entry#"${entry%%[![:space:]]*}"}"; entry="${entry%"${entry##*[![:space:]]}"}"
    [ -n "$entry" ] || continue
    if [ "${entry%/}" = "$DATA_DIR" ]; then found=1; elif data_dir_former "${entry%/}" && [ ! -d "$entry" ]; then continue; fi
    list="${list:+$list;}$entry"
  done
  [ "$found" = 1 ] || list="${list:+$list;}$DATA_DIR"
  printf '%s' "$list"
}
# gateway_app_data: GATEWAY_APP_DATA names the data folder of the app after every run (the self test only checks what is listed)
gateway_app_data() {
  local file="$GATEWAY_ENV_FILE" name=GATEWAY_APP_DATA old cur list
  [ -e "$file" ] || file="${file%/*}/$GW_ENV_OLD"
  [ -f "$file" ] && [ ! -L "$file" ] || return 0
  old="$(legacy_old_name "$name")"
  if [ -n "$old" ] && grep -qE "^[[:space:]]*$old[[:space:]]*=" "$file" && ! grep -qE "^[[:space:]]*$name[[:space:]]*=" "$file"; then name="$old"; fi
  cur="$(gateway_value GATEWAY_APP_DATA)"; list="$(app_data_list "$cur")"
  [ "$list" = "$cur" ] || env_line_set "$file" "$name" "$list"
}

# gateway_url_local: does the app talk to the gateway on this machine? (no GATEWAY_URL counts as yes)
gateway_url_local() { case "$(env_value GATEWAY_URL)" in ""|http://127.0.0.1[:/]*|http://localhost[:/]*) return 0 ;; esac; return 1; }
# app_url_follow <internal port>: GATEWAY_URL with the default port follows the port of the gateway; an own local address only gets a warning
app_url_follow() {
  local cur want="http://127.0.0.1:$1"
  cur="$(env_value GATEWAY_URL)"; cur="${cur%/}"
  case "$cur" in
    ""|"$want") ;;
    http://127.0.0.1:3101) env_line_set "$ENV_FILE" GATEWAY_URL "$want" && echo "    Hinweis: GATEWAY_URL zeigt jetzt auf $want (vorher $cur)." ;;
    http://127.0.0.1:*|http://localhost:*)
      echo "    WARNUNG: GATEWAY_URL ist $cur, der Gast-Zugang hört für die App auf Port $1. Trage in $ENV_FILE GATEWAY_URL=$want ein und starte: systemctl restart $NAME" ;;
  esac
}
# app_key_former <path>: a key copy in the default or the earlier data folder
app_key_former() { case "${1##*/}" in gateway-key.json|"${GW_APP_KEY_OLD:-gateway-key.json}") data_dir_former "${1%/*}" ;; *) return 1 ;; esac; }
# app_key_safe <old path>: may GATEWAY_KEY_FILE go to the copy in the data folder? Only if that copy is the same key or the old file is gone
app_key_safe() {
  [ -f "$GATEWAY_APP_KEY" ] && [ ! -L "$GATEWAY_APP_KEY" ] || return 1
  [ -e "$1" ] || return 0
  cmp -s "$1" "$GATEWAY_APP_KEY" || { gateway_url_local && cmp -s "$GATEWAY_KEY_FILE" "$GATEWAY_APP_KEY"; }
}
# app_key_note <own path>: an own key file stays; say so, and say what to do if it does not hold the key of the gateway
app_key_note() {
  gateway_url_local || return 0
  if cmp -s "$1" "$GATEWAY_APP_KEY"; then echo "    Hinweis: GATEWAY_KEY_FILE ist eine eigene Datei ($1). Sie bleibt, Updates erneuern sie nicht."
  else
    echo "    WARNUNG: GATEWAY_KEY_FILE zeigt auf $1. Dort liegt nicht der Schlüssel des Gast-Zugangs auf diesem Rechner."
    echo "             Nutzt du diesen Gast-Zugang, trage in $ENV_FILE GATEWAY_KEY_FILE=$GATEWAY_APP_KEY ein und starte: systemctl restart $NAME"
  fi
}
# app_key_follow: GATEWAY_KEY_FILE of the app moves with the data folder. It never deletes or copies a key: the old file stays where it is
app_key_follow() {
  local cur
  cur="$(env_value GATEWAY_KEY_FILE)"
  { [ -n "$cur" ] && [ "$cur" != "$GATEWAY_APP_KEY" ]; } || return 0
  if ! app_key_former "$cur"; then app_key_note "$cur"; return 0; fi
  if ! app_key_safe "$cur"; then
    echo "    WARNUNG: GATEWAY_KEY_FILE zeigt noch auf den früheren Ordner ($cur)."
    echo "             Kopiere die Datei nach $GATEWAY_APP_KEY, trage diesen Pfad in $ENV_FILE ein und starte: systemctl restart $NAME"
    return 0
  fi
  env_line_set "$ENV_FILE" GATEWAY_KEY_FILE "$GATEWAY_APP_KEY" && echo "    Hinweis: GATEWAY_KEY_FILE zeigt jetzt auf $GATEWAY_APP_KEY (die alte Datei $cur bleibt liegen)."
}
# clamd_entry_follow <socket of clamd.conf>: the default socket in gateway.env follows clamd.conf; a socket that does not exist is named
clamd_entry_follow() {
  local cur
  cur="$(gateway_value GATEWAY_CLAMD)"
  case "$cur" in
    ""|"$1") ;;
    unix:/run/clamav/clamd.ctl) env_line_set "$GATEWAY_ENV_FILE" GATEWAY_CLAMD "$1" ;;
    unix:*) [ -S "${cur#unix:}" ] || echo "    WARNUNG: GATEWAY_CLAMD ist $cur, clamd nutzt ${1#unix:}. Trage in $GATEWAY_ENV_FILE GATEWAY_CLAMD=$1 ein." ;;
  esac
}
# clamd_entry_orphan: clamd is gone but still entered: the gateway would reject every file it cannot check
clamd_entry_orphan() {
  case "$(gateway_value GATEWAY_CLAMD)" in
    unix:*) echo "    WARNUNG: In $GATEWAY_ENV_FILE steht GATEWAY_CLAMD, aber clamd fehlt. Der Gast-Zugang lehnt dann Dateien ab: Leere den Eintrag oder starte mit WITH_CLAMD=1." ;;
  esac
}
# user_home_follow: the home of the app user is the data folder; after a move it would still name the former one
user_home_follow() {
  local home
  home="$(getent passwd "$NAME" 2>/dev/null | cut -d: -f6)" || return 0
  if [ -n "$home" ] && data_dir_former "$home"; then usermod -d "$DATA_DIR" "$NAME" 2>/dev/null || true; fi
}
# own_dirs_note: an own print or library folder that still points into the former data folder keeps being used; say so
own_dirs_note() {
  local w p
  for w in PRINTFILES_DIR LIBRARY_DIR; do
    p="$(env_value "$w")"; p="${p%/}"
    [ -n "$p" ] && data_dir_former "${p%/*}" || continue
    echo "    WARNUNG: $w zeigt noch in den früheren Datenordner ($p). Die App nutzt weiter diesen Ordner."
    echo "             Verschiebe die Dateien nach $DATA_DIR/${p##*/}, lösche die Zeile $w in $ENV_FILE und starte dieses Skript erneut."
  done
}
# ---- End settings that follow ----

# gateway_on <value>: 0 if the value means "on" (as the gateway itself: 1, true, yes, on; the old values of the table, kind value, count too)
gateway_on() {
  case "$(alias_new value "${1,,}")" in 1|true|yes|on) return 0 ;; esac
  return 1
}

# as_gateway <command …>: run a command as the gateway user, with the data folder of the gateway (never as root: otherwise the self test says nothing)
as_gateway() {
  if command -v runuser >/dev/null 2>&1; then runuser -u "$GATEWAY_NAME" -- env GATEWAY_DATA_DIR="$GATEWAY_DIR" "$@"
  else su -s /bin/sh "$GATEWAY_NAME" -c "GATEWAY_DATA_DIR='$GATEWAY_DIR' $*"; fi
}

# gateway_folder_backup: the gateway folder belongs to the gateway user; a taken-over gateway could put links against root there
# (gateway.env → /etc/passwd). So before anything else: stop the service, remove or put aside all links and everything unexpected at the two files.
# The gateway is started again afterwards by gateway_start (only if it is on).
gateway_folder_backup() {
  local f
  mkdir -p "$GATEWAY_DIR"
  gw_stop
  if [ -n "$(find "$GATEWAY_DIR" -xdev -type l -print -quit 2>/dev/null)" ]; then
    echo "    WARNUNG: Im Ordner des Gast-Zugangs lagen Links. Sie werden entfernt (Verdacht auf einen übernommenen Gast-Zugang):"
    find "$GATEWAY_DIR" -xdev -type l -print -delete 2>/dev/null | sed 's/^/      /' || true
  fi
  for f in "$GATEWAY_ENV_FILE" "${GATEWAY_ENV_FILE%/*}/$GW_ENV_OLD" "$GATEWAY_KEY_FILE"; do
    if [ -e "$f" ] && [ ! -f "$f" ]; then
      echo "    WARNUNG: $f ist keine gewöhnliche Datei, beiseite gelegt als $f.suspect"
      rm -rf "$f.suspect"; mv -f "$f" "$f.suspect"
    fi
  done
}

# gateway_user: user without login, data folder 750 (the app data stays unreadable for it: /var/lib/layerholm is 750). Always set the ownership anew:
# an archive packed on Windows brings foreign numbers (test container, 09.12.)
gateway_user() {
  id "$GATEWAY_NAME" >/dev/null 2>&1 || useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$GATEWAY_NAME"
  mkdir -p "$GATEWAY_DIR"
  chown -hR "$GATEWAY_NAME:$GATEWAY_NAME" "$GATEWAY_DIR"
  chmod 750 "$GATEWAY_DIR"
}

# gateway_config: create gateway.env the first time, later only add missing entries
gateway_config() {
  local new=0 active=0
  [ -e "$GATEWAY_ENV_FILE" ] || [ -L "$GATEWAY_ENV_FILE" ] || new=1
  if [ "$new" = 1 ]; then
    [ "$WITH_GATEWAY" = 1 ] && active=1
    ( set -C; cat > "$GATEWAY_ENV_FILE" ) <<EOF
# Settings of the guest gateway – after a change: systemctl restart $GATEWAY_SERVICE
# Off by default. Switch on: GATEWAY_ENABLED=1, then  systemctl enable --now $GATEWAY_SERVICE
# Access from outside (Caddy in front): bash $APP_DIR/gateway/gateway-https.sh <name>   (sets GATEWAY_PROXY, GATEWAY_COOKIE_SECURE, GATEWAY_HOST)
# File uploads of the guests: GATEWAY_FILES=1 (and in the app the feature "Modelle der Gäste"). Instant scan: leave GATEWAY_CLAMD= empty = off.
# With GATEWAY_CLAMD set, the gateway rejects files that clamd cannot check (too large or clamd not reachable); GATEWAY_CLAMD_STRICT=0 switches that off.
GATEWAY_ENABLED=$active
EOF
  fi
  env_file_rewrite "$GATEWAY_ENV_FILE"
  gateway_app_data
  chown -h "$GATEWAY_NAME:$GATEWAY_NAME" "$GATEWAY_ENV_FILE"
  [ -L "$GATEWAY_ENV_FILE" ] || chmod 600 "$GATEWAY_ENV_FILE"
}

# gateway_key: create the sync key (only if there is none) and give the app a copy (the app cannot read the folder of the gateway).
# The key of the gateway counts; if the copy differs (e.g. after restoring), it is replaced.
gateway_key() {
  [ -f "$GATEWAY_KEY_FILE" ] || as_gateway node "$APP_DIR/gateway/server.js" --create-key
  if [ -L "$GATEWAY_KEY_FILE" ] || [ ! -f "$GATEWAY_KEY_FILE" ]; then echo "    WARNUNG: Schlüssel des Gast-Zugangs fehlt oder ist ein Link, keine Kopie für die App"; return 1; fi
  app_key_put "$GATEWAY_KEY_FILE" "$GATEWAY_APP_KEY"
  local port host
  port="$(port_check "$(gateway_value GATEWAY_SYNC_PORT)")"; host="$(gateway_value GATEWAY_SYNC_HOST)"
  host_valid "$host" || { echo "    Hinweis: GATEWAY_SYNC_HOST in $GATEWAY_ENV_FILE sieht nicht gültig aus. GATEWAY_URL der App von Hand eintragen."; return 0; }
  case "$host" in ""|127.0.0.1) ;; *) echo "    Hinweis: GATEWAY_SYNC_HOST ist $host. GATEWAY_URL der App (https-Adresse) von Hand eintragen."; return 0 ;; esac
  app_url_follow "$port"
  gateway_append "$ENV_FILE" GATEWAY_URL "http://127.0.0.1:$port"
  gateway_append "$ENV_FILE" GATEWAY_KEY_FILE "$GATEWAY_APP_KEY"
  app_key_follow
}

# mb_of <size>: whole megabytes from a clamd value (60M, 1G, 512K, bytes); 0 for an unreadable value
mb_of() {
  local n="${1%[KkMmGg]}"
  case "$n" in ""|*[!0-9]*) echo 0; return ;; esac
  case "$1" in *[Gg]) echo $((n * 1024)) ;; *[Mm]) echo "$n" ;; *[Kk]) echo $((n / 1024)) ;; *) echo $((n / 1048576)) ;; esac
}

# clamd_set <file> <name> <value> [minimum]: set a line in clamd.conf; with "minimum" only raise, never lower
clamd_set() {
  local old
  if [ "${4:-}" = mindestens ]; then
    old="$(grep -E "^$2[[:space:]]" "$1" 2>/dev/null | tail -n 1 | awk '{print $2}' || true)"
    [ "$(mb_of "${old:-0}")" -ge "$(mb_of "$3")" ] && return 0
  fi
  if grep -qE "^$2[[:space:]]" "$1"; then sed -i "s|^$2[[:space:]].*|$2 $3|" "$1"; else printf '%s %s\n' "$2" "$3" >> "$1"; fi
}

# memory_mb: memory in MB (from /proc/meminfo; LAYERHOLM_MEM_KB overrides it for tests); 0 for an unreadable value
memory_mb() {
  local kb="${LAYERHOLM_MEM_KB:-$(awk '/^MemTotal:/ {print $2}' /proc/meminfo 2>/dev/null || true)}"
  case "$kb" in ""|*[!0-9]*) echo 0 ;; *) echo $((kb / 1024)) ;; esac
}
# From this much memory (nominally 4 GB, minus the kernel) clamd may occupy double when reloading
CLAMD_CONCURRENT_FROM_MB=3500

# ---- Little memory and ClamAV ----
# ClamAV needs about 1 GB for its signatures. Below this value (a machine sold as 2 GB reports somewhat less) the script warns, it does not stop.
CLAMAV_WARN_BELOW_MB=1800
# clamav_oom_first <service>: when memory runs out, the kernel ends ClamAV before the app. Raising the value of ClamAV works in a
# container without privileges too; lowering the value of the app would not.
clamav_oom_first() {
  local dir="${ROOT_DIR:-}/etc/systemd/system/$1.service.d" text
  text="$(printf '# Layerholm install.sh: when memory runs out, ClamAV ends before the app\n[Service]\nOOMScoreAdjust=500')"
  [ "$(cat "$dir/layerholm-oom.conf" 2>/dev/null)" = "$text" ] && return 0
  mkdir -p "$dir" && printf '%s\n' "$text" > "$dir/layerholm-oom.conf" || return 0
  systemctl daemon-reload 2>/dev/null || true
  systemctl try-restart --no-block "$1" 2>/dev/null || true
}
# clamav_memory: before ClamAV is set up
clamav_memory() {
  local mb
  mb="$(memory_mb)"
  if [ "$mb" -gt 0 ] && [ "$mb" -lt "$CLAMAV_WARN_BELOW_MB" ]; then
    echo "WARNUNG: Dieser Rechner hat nur $mb MB Arbeitsspeicher. Der Virenscanner ClamAV braucht allein rund 1 GB."
    echo "         Wird der Speicher knapp, beendet Linux Programme. Gib dem Rechner mindestens 2 GB"
    echo "         oder verzichte auf den Scanner (Dateien von Gästen bleiben dann ungeprüft):  NO_CLAMAV=1 bash layerholm/install.sh"
  fi
  clamav_oom_first clamav-freshclam
  clamav_oom_first clamav-daemon
}
# ---- End little memory ----

# gateway_clamd: instant scan when clamd is there (E6: without clamd the gateway runs anyway, only without instant scan; the app always scans)
gateway_clamd() {
  local conf="$ROOT_DIR/etc/clamav/clamd.conf" sock
  if [ "$WITH_CLAMD" = 1 ] && ! command -v clamd >/dev/null 2>&1; then
    echo "==> clamd (ClamAV-Dienst) für den Sofortscan des Gast-Zugangs installieren"
    apt-get install -y -qq clamav-daemon clamav-freshclam >/dev/null 2>&1 || echo "    clamav-daemon nicht installierbar, der Gast-Zugang läuft ohne Sofortscan"
  fi
  if ! { command -v clamd >/dev/null 2>&1 && [ -f "$conf" ] && getent group clamav >/dev/null; }; then
    echo "    Kein clamd, Gast-Zugang ohne Sofortscan (WITH_CLAMD=1 bash install.sh holt ihn)"; clamd_entry_orphan; return 0
  fi
  usermod -aG clamav "$GATEWAY_NAME"; usermod -aG clamav "$NAME"
  clamd_set "$conf" LocalSocketMode 660
  clamd_set "$conf" StreamMaxLength 60M mindestens
  clamd_set "$conf" MaxFileSize 60M mindestens
  # archives above MaxScanSize would silently count as clean (bk2-3); this way they report a finding and the file is rejected
  clamd_set "$conf" AlertExceedsMax yes
  # When reloading the signatures clamd holds the old and the new database in memory at the same time: calmly about 1 GB, briefly up to 2 GB (bt11-6).
  # On devices with little memory it therefore reloads one after the other (a short scan pause instead of double memory).
  if [ "$(memory_mb)" -lt "$CLAMD_CONCURRENT_FROM_MB" ]; then clamd_set "$conf" ConcurrentDatabaseReload no; fi
  sock="$(grep -E '^LocalSocket[[:space:]]' "$conf" | tail -n 1 | awk '{print $2}' || true)"
  gateway_append "$GATEWAY_ENV_FILE" GATEWAY_CLAMD "unix:${sock:-/run/clamav/clamd.ctl}"
  clamd_entry_follow "unix:${sock:-/run/clamav/clamd.ctl}"
  systemctl try-restart --no-block clamav-daemon 2>/dev/null || true
}

# gateway_hide_data <service file>: with an own data folder that one is closed to the gateway; "-" in front, a missing folder
# (the default one is not created then) must not stop the service
gateway_hide_data() {
  local def="${ROOT_DIR:-}/var/lib/layerholm"
  case "$DATA_DIR" in "$def"|*[[:space:]]*) return 0 ;; esac
  sed -i "s#^InaccessiblePaths=.*#InaccessiblePaths=-$DATA_DIR -$def#" "$1"
}
# gateway_service_file: take over the service file from the package (only if it changed). Own changes belong in a drop-in file
# (systemctl edit layerholm-gateway). With a practice folder (ROOT_DIR) the fixed paths are rewritten.
gateway_service_file() {
  local folder service target src_unit tmp
  folder="$(gw_folder)"; [ -n "$folder" ] || return 1
  service="$(gw_service)"; target="$(gw_unit_path "$service")"; src_unit="$APP_DIR/$folder/$service.service"
  [ -f "$src_unit" ] || return 1
  tmp="$(mktemp)"
  if [ -n "$ROOT_DIR" ]; then
    sed -e "s#/var/lib/$GATEWAY_NAME#@PFORTE@#g" -e "s#/opt/layerholm#$APP_DIR#g" -e "s#/var/lib/layerholm#$DATA_DIR#g" -e "s#@PFORTE@#$GATEWAY_DIR#g" "$src_unit" > "$tmp"
  else cp "$src_unit" "$tmp" || { rm -f "$tmp"; return 1; }; fi
  gateway_hide_data "$tmp"
  # written beside it and renamed: a full disk never leaves half a service file
  if ! cmp -s "$tmp" "$target" 2>/dev/null; then install -m 644 "$tmp" "$target.new" && mv -f "$target.new" "$target"; systemctl daemon-reload; fi
  rm -f "$tmp"
}

# gateway_healthy: service active and /health of the internal port answers, afterwards no new restarts (crash seconds after the start)
gateway_healthy() {
  local deadline=$((SECONDS + GATEWAY_PROBE_SECONDS)) host port n0 n service probed=""
  service="$(gw_service)"
  host="$(gateway_value GATEWAY_SYNC_HOST)"; port="$(port_check "$(gateway_value GATEWAY_SYNC_PORT)")"
  host_valid "$host" || host=127.0.0.1
  case "$host" in ""|0.0.0.0|::) host=127.0.0.1 ;; esac
  case "$host" in *:*) host="[$host]" ;; esac
  n0="$(systemctl show -p NRestarts --value "$service" 2>/dev/null || true)"; case "$n0" in ''|*[!0-9]*) n0=0 ;; esac
  # at least one probe: on a loaded machine the lines above can take longer than the whole wait time
  while [ "$SECONDS" -lt "$deadline" ] || [ -z "$probed" ]; do
    probed=1
    if systemctl is-active --quiet "$service" && curl -g -fsS -m 2 -o /dev/null "http://$host:$port/health" 2>/dev/null; then
      sleep 3
      n="$(systemctl show -p NRestarts --value "$service" 2>/dev/null || true)"; case "$n" in ''|*[!0-9]*) n=0 ;; esac
      systemctl is-active --quiet "$service" && [ "$n" -le "$n0" ] && return 0
      return 1
    fi
    sleep 1
  done
  return 1
}

# gateway_schema_hint: the gateway does not start after a rollback. The most common reason is a database (old or new name) with a newer schema (the old gateway
# refuses it and never overwrites). The hint names the way (bt11-9).
gateway_schema_hint() {
  local service db
  service="$(gw_service)"
  if [ -n "$(journalctl -u "$service" -n 30 --no-pager 2>/dev/null | grep -iE 'schema')" ]; then
    echo "    Der Gast-Zugang lehnt seine Datenbank ab (neueres Schema). So geht es weiter:"
    echo "      systemctl stop $service"
    db=gateway.db; [ "$GATEWAY_NAME" != "$GW_NAME_OLD" ] || db="$GW_DB_OLD"
    echo "      mv $GATEWAY_DIR/$db $GATEWAY_DIR/$db.new-state   (-wal und -shm daneben auch)"
    echo "      systemctl start $service"
    echo "    Danach in der App: Mehr › Gäste › Fristen und Löschungen › Gast-Zugang neu aufbauen (die App ist die Wahrheit, die Gäste kommen zurück)."
  else
    echo "    Der Gast-Zugang läuft nicht: journalctl -u $service -n 50"
  fi
}

# update_shared_back: the new gateway does not run although there is a previous one. App and gateway go back to the previous version together
# (bt11-3). A new app with an old gateway would speak different protocol versions for good: guests would log in, the app would fetch nothing
# and could not lock a guest. The script ends with return value 1.
update_shared_back() {
  recovery_begin
  UPDATE_RUNNING=0; UNDO=""; trap - EXIT
  echo "    Der neue Gast-Zugang läuft nicht. App und Gast-Zugang gehen gemeinsam auf die vorige Fassung zurück (die verworfene liegt unter $FAILED_DIR)."
  roll_back   # restores the gateway service file and starts the gateway if it was switched on (GATEWAY_WANTED)
  healthy_target_read
  if healthy "${HEALTH_PORT:-3000}" "$PROBE_SECONDS"; then echo "    Die vorige App läuft wieder."; else echo "    WARNUNG: Auch die vorige App läuft nicht (journalctl -u $NAME -n 50)."; fi
  if [ "$GATEWAY_WANTED" = 1 ]; then
    if gateway_healthy; then echo "    Der vorige Gast-Zugang läuft wieder."; else gateway_schema_hint; fi
  fi
  echo "FEHLER: Das Update ist NICHT eingespielt (Paket prüfen, ggf. neu herunterladen)."
  output_close
  exit 1
}

# gateway_roll_back: the new gateway does not start. If there is a previous gateway (from .old), app and gateway go back together (update_shared_back).
# Without a previous gateway (first setup of the gateway) only it stays off and the app is updated.
gateway_roll_back() {
  gw_stop
  GATEWAY_ROLLED_BACK=1
  if [ -d "$OLD_DIR/$GW_FOLDER_OLD" ] || [ -d "$OLD_DIR/gateway" ]; then
    update_shared_back
  else
    echo "    Es gibt keinen vorigen Gast-Zugang; er bleibt aus (journalctl -u $GATEWAY_SERVICE -n 50)."
  fi
}

# gateway_start: switch on and check if GATEWAY_ENABLED is set; otherwise stop and disable the service
gateway_start() {
  if gateway_on "$(gateway_value GATEWAY_ENABLED)"; then
    systemctl enable "$GATEWAY_SERVICE" >/dev/null 2>&1 || true
    systemctl restart "$GATEWAY_SERVICE"
    if gateway_healthy; then echo "    Der Gast-Zugang läuft (Gäste-Port ${GATEWAY_PORT_SHOWN:-3100}, interner Port nur für die App)."; return 0; fi
    echo "WARNUNG: Der Gast-Zugang läuft nach ${GATEWAY_PROBE_SECONDS} s nicht."
    journalctl -u "$GATEWAY_SERVICE" -n 15 --no-pager 2>&1 || true
    gateway_roll_back
  else
    systemctl disable --now "$GATEWAY_SERVICE" >/dev/null 2>&1 || true
    echo "    Gast-Zugang eingerichtet, aber aus (GATEWAY_ENABLED=1 in $GATEWAY_ENV_FILE, dann systemctl enable --now $GATEWAY_SERVICE)."
  fi
}

# gateway_preflight <folder gateway/ of the new version>: starts it briefly with an empty data folder and its own key on free ports while the current
# version is still running. Catches missing modules, syntax errors and wrong Node version before the swap. Return value 0 = healthy. NO_PROBE=1 switches it off.
gateway_preflight() {
  if [ "$NO_PROBE" = "1" ]; then return 0; fi
  local dir pid port ok=1
  dir="$(mktemp -d)"
  port="$(node -e 'const s=require("net").createServer().listen(0,"127.0.0.1",()=>{console.log(s.address().port);s.close()})')"
  ( cd "$1" && ( GATEWAY_DATA_DIR="$dir/data" probe_run "$dir" node --disable-warning=ExperimentalWarning server.js --create-key >/dev/null 2>&1 ) \
      && GATEWAY_ENABLED=1 GATEWAY_DATA_DIR="$dir/data" GATEWAY_PORT=0 GATEWAY_HOST=127.0.0.1 GATEWAY_SYNC_PORT="$port" \
        probe_run "$dir" node --disable-warning=ExperimentalWarning server.js >"$dir/log" 2>&1 ) &
  pid=$!
  for _ in $(seq 1 30); do
    if curl -fsS -m 2 -o /dev/null "http://127.0.0.1:$port/health" 2>/dev/null; then ok=0; break; fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  kill "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
  if [ "$ok" != 0 ]; then tail -n 15 "$dir/log" 2>/dev/null || true; fi
  rm -rf "$dir"
  return "$ok"
}

# gateway_separation_check: self test as the gateway user (the result goes to the app)
gateway_separation_check() {
  as_gateway node "$APP_DIR/gateway/server.js" --check-separation && return 0
  echo "    WARNUNG: Der Benutzer des Gast-Zugangs kann Daten der App lesen. Rechte von $DATA_DIR prüfen (sollte 750 sein)."
}
# gateway_follow_only: NO_GATEWAY=1 sets nothing up, but what names the data folder still has to fit: service file, self test, key path of the app
gateway_follow_only() {
  [ -f "$GATEWAY_ENV_FILE" ] || [ -f "${GATEWAY_ENV_FILE%/*}/$GW_ENV_OLD" ] || return 0
  gw_stop
  if [ -f "$(gw_unit_path "$(gw_service)")" ]; then gateway_service_file || true; fi
  gateway_app_data
  [ -f "$APP_DIR/gateway/server.js" ] && gateway_separation_check
  app_key_follow
}

# gateway_setup: everything in the right order; an error here must never stop the update of the app
gateway_setup() {
  if [ "$NO_GATEWAY" = 1 ]; then
    echo "==> Gast-Zugang übersprungen (NO_GATEWAY=1)"
    # the update stopped a set-up gateway (file swap); start it again with the new files, otherwise it would stay off
    if [ -n "$(gw_folder)" ]; then
      # R32 E1a: if the gateway ran under the old service name, it now gets the new service file and starts under the new name
      GW_WAS_ON=0; gw_switch
      gateway_follow_only
      if [ "$GW_WAS_ON" = 1 ] && gateway_service_file; then systemctl enable "$(gw_service)" >/dev/null 2>&1 || true; fi
      if { [ -f "$GATEWAY_ENV_FILE" ] || [ -f "${GATEWAY_ENV_FILE%/*}/$GW_ENV_OLD" ]; } && systemctl is-enabled --quiet "$(gw_service)" 2>/dev/null; then
        systemctl restart "$(gw_service)" 2>/dev/null || echo "WARNUNG: Gast-Zugang startet nicht wieder: journalctl -u $(gw_service)"
      fi
    fi
    return 0
  fi
  if [ -z "$(gw_folder)" ]; then echo "==> Gast-Zugang: nicht im Paket, übersprungen"; return 0; fi
  echo "==> Gast-Zugang einrichten"
  gw_switch
  gateway_folder_backup
  gateway_user
  gateway_config
  gateway_key
  gateway_clamd
  gateway_service_file
  gateway_separation_check
  GATEWAY_PORT_SHOWN="$(gateway_value GATEWAY_PORT)"; case "$GATEWAY_PORT_SHOWN" in *[!0-9]*) GATEWAY_PORT_SHOWN=3100 ;; esac
  gateway_start
}
# ---- End guest gateway --------------------------------------------------------------------------------------------------------

# ---- Samba check and removal (R27, R28) -----------------------------------------------------------------------------------
SMB_CONF="$ROOT_DIR/etc/samba/smb.conf"

# smb_foreign_taken: 0 if an SMB server is already listening on port 445 that is not our share (no print files section in
# smb.conf). Then the script sets up no second share (two SMB servers, two user databases). SMB_FORCE=1 forces it.
smb_foreign_taken() {
  [ "${SMB_FORCE:-0}" = 1 ] && return 1
  grep -q '^\[druckdateien\]' "$SMB_CONF" 2>/dev/null && return 1
  [ -n "$(ss -ltnH 2>/dev/null | awk '{print $4}' | grep -E '(^|:)445$')" ]
}

# smb_section_remove: take the print files section out of smb.conf (copy: smb.conf.<before-removal suffix>); 0 if it was there
smb_section_remove() {
  grep -q '^\[druckdateien\]' "$SMB_CONF" 2>/dev/null || return 1
  cp -p "$SMB_CONF" "$SMB_CONF$SFX_REMOVE" || return 1   # without a copy the file is not rewritten
  awk '/^\[/ { skip = ($0 == "[druckdateien]") } !skip { print }' "$SMB_CONF$SFX_REMOVE" > "$SMB_CONF"
}

# smb_share_path: the path of our share (empty without one)
smb_share_path() {
  awk '/^\[/ { ours = ($0 == "[druckdateien]") }
    ours && /^[[:space:]]*path[[:space:]]*=/ { sub(/^[^=]*=[[:space:]]*/, ""); sub(/[[:space:]]*$/, ""); print; exit }' "$SMB_CONF" 2>/dev/null || true
}
# print_dir_app: the folder the app writes print files to (PRINTFILES_DIR of the settings file, otherwise the one in the data folder)
print_dir_app() {
  local p
  p="$(env_value PRINTFILES_DIR)"; p="${p%/}"
  case "$p" in /*|[A-Za-z]:/*) case "$p" in "$ROOT_DIR"/*) ;; *) p="$ROOT_DIR$p" ;; esac; printf '%s' "$p" ;; *) printf '%s' "$PRINT_DIR" ;; esac
}
# print_dir_standard <path>: a print folder this script writes: in the current, the default or the earlier data folder (also under its old name)
print_dir_standard() {
  local name="${1##*/}" dir="${1%/*}"
  [ "$name" = printfiles ] || [ "$name" = "${OLD_PRINT_DIR:-printfiles}" ] || return 1
  [ "$dir" = "$DATA_DIR" ] || data_dir_former "$dir"
}
# smb_path_follow: the share names the folder the app uses. A standard path moves along, an own one stays and is named
smb_path_follow() {
  local cur want work
  cur="$(smb_share_path)"; cur="${cur%/}"
  [ -n "$cur" ] && [ -n "${PRINT_DIR:-}" ] || return 0
  want="$(print_dir_app)"
  [ "$cur" != "$want" ] || return 0
  if ! print_dir_standard "$cur"; then
    echo "    WARNUNG: Die Freigabe druckdateien zeigt auf $cur, die App legt Druckdateien aber in $want ab."
    echo "             Soll die Freigabe das zeigen, trage in $SMB_CONF bei „path =“ $want ein und starte: systemctl restart smbd"
    return 0
  fi
  cp -p "$SMB_CONF" "$SMB_CONF$SFX_PRINTFILES" || return 0
  work="$(mktemp)"
  if L_PATH="$want" awk '/^\[/ { ours = ($0 == "[druckdateien]") }
      ours && /^[[:space:]]*path[[:space:]]*=/ { print "   path = " ENVIRON["L_PATH"]; next } { print }' "$SMB_CONF$SFX_PRINTFILES" > "$work"; then
    cat "$work" > "$SMB_CONF" || cat "$SMB_CONF$SFX_PRINTFILES" > "$SMB_CONF"
  fi
  rm -f "$work"
  echo "    Samba: Pfad der Freigabe steht jetzt auf $want (Kopie: $SMB_CONF$SFX_PRINTFILES)"
  systemctl try-restart smbd 2>/dev/null || true
}

# service_off <service>: stop and disable (a missing service is no error)
service_off() { systemctl disable --now "$1" >/dev/null 2>&1 || true; }

# remove_samba: share and the SMB user gone; smbd shut down if no other share is in smb.conf afterwards
remove_samba() {
  smb_section_remove || return 0
  echo "    Samba: Abschnitt [druckdateien] aus $SMB_CONF genommen (Kopie: $SMB_CONF$SFX_REMOVE)"
  smbpasswd -x druck >/dev/null 2>&1 || true
  id druck >/dev/null 2>&1 && userdel druck 2>/dev/null || true
  if [ -n "$(grep -E '^\[' "$SMB_CONF" | grep -viE '^\[(global|homes|printers|print\$)\]')" ]; then
    systemctl restart smbd 2>/dev/null || true
    echo "    Samba: andere Freigaben vorhanden, smbd läuft weiter"
  else
    service_off smbd; service_off nmbd
    echo "    Samba: keine Freigabe mehr, smbd und nmbd angehalten und abgeschaltet"
  fi
}

# remove_caddy: only the Caddyfile with the marker layerholm-proxy (created by this script); the original file (.orig) comes back
remove_caddy() {
  grep -q 'layerholm-proxy' "$CADDYFILE" 2>/dev/null || return 0
  cp -p "$CADDYFILE" "$CADDYFILE$SFX_REMOVE" || return 0
  if [ -f "$CADDYFILE.orig" ]; then mv -f "$CADDYFILE.orig" "$CADDYFILE"; else rm -f "$CADDYFILE"; fi
  service_off caddy
  echo "    Caddy: Caddyfile von Layerholm entfernt (Kopie: $CADDYFILE$SFX_REMOVE), caddy angehalten und abgeschaltet"
}

# remove_services: shut down both services, delete service files and program folder
remove_services() {
  local d
  if command -v helper_remove >/dev/null 2>&1; then helper_remove; rm -f "$HELPER_LOG"; fi   # defined further below (tests extract this region alone)
  for d in "$GATEWAY_SERVICE" "$GW_SERVICE_OLD" "$NAME"; do service_off "$d"; done
  rm -f "$UNIT_FILE" "$GATEWAY_UNIT" "${GATEWAY_UNIT%/*}/$GW_SERVICE_OLD.service" "$GATEWAY_UNIT$SFX_ROLLBACK" "$GATEWAY_UNIT$SFX_ROLLBACK_OLD" "${GATEWAY_UNIT%/*}/$GW_SERVICE_OLD.service$SFX_RENAME" "${GATEWAY_UNIT%/*}/$GW_SERVICE_OLD.service$SFX_RENAME_OLD"
  for d in clamav-freshclam clamav-daemon; do
    rm -f "${ROOT_DIR:-}/etc/systemd/system/$d.service.d/layerholm-oom.conf"
    rmdir "${ROOT_DIR:-}/etc/systemd/system/$d.service.d" 2>/dev/null || true
  done
  systemctl daemon-reload 2>/dev/null || true
  rm -rf "${APP_DIR:?}" "$UPDATE_LOG" ${RUN_LOG:+"$RUN_LOG"}
  local folder older
  for folder in "$NEW_DIR" "$OLD_DIR" "$PREVIOUS_DIR" "$FAILED_DIR" "$APP_DIR.swap" "$UNIT_OLD"; do
    older="$(folder_old_name "$folder")"
    rm -rf "${folder:?}" ${older:+"$older"}
  done
  echo "    Dienste $NAME und $GATEWAY_SERVICE angehalten, abgeschaltet und gelöscht; Programmordner $APP_DIR entfernt"
}

# data_dir_adopt: DATA_DIR of the settings file (with ROOT_DIR in front) for removing, the way back and the space check. A value that is
# empty, not absolute or a system folder is not taken over; DATA_DIR_REFUSED then says why.
DATA_DIR_REFUSED=""
data_dir_adopt() {
  local d real root
  grep -qE '^[[:space:]]*DATA_DIR=' "$ENV_FILE" 2>/dev/null || return 0
  d="$(env_value DATA_DIR)"
  case "$d" in /*|[A-Za-z]:/*) ;; *) DATA_DIR_REFUSED="DATA_DIR in $ENV_FILE ist leer oder kein vollständiger Pfad"; return 0 ;; esac
  case "$d" in "$ROOT_DIR"/*) ;; *) d="$ROOT_DIR$d" ;; esac
  real="$(cd -P -- "$d" 2>/dev/null && pwd -P)" || return 0   # no such folder: the default stays
  root="$(cd -P -- "${ROOT_DIR:-/}" && pwd -P)"; [ "$root" != / ] || root=""
  case "${real#"$root"}" in
    ""|/|/bin|/boot|/dev|/etc|/home|/lib|/lib64|/media|/mnt|/opt|/proc|/root|/run|/sbin|/srv|/sys|/tmp|/usr|/usr/local|/var|/var/lib|/var/log)
      DATA_DIR_REFUSED="DATA_DIR in $ENV_FILE zeigt auf einen Systemordner ($d)"; return 0 ;;
  esac
  DATA_DIR="${d%/}"
}

# data_dir_install: install and update work on the data folder of the settings file, also when it does not exist yet, so the default
# folder is never created beside an own one. A value the script must not work on (relative, system folder) ends it before any change.
data_dir_install() {
  local d
  d="$(env_value DATA_DIR)"
  [ -n "$d" ] || return 0   # no line or an empty one: the app uses the default as well
  data_dir_adopt
  if [ -n "$DATA_DIR_REFUSED" ]; then
    echo "FEHLER: $DATA_DIR_REFUSED. Trage dort einen eigenen Ordner ein oder lösche die Zeile und starte das Skript neu. Nichts wurde geändert."
    exit 1
  fi
  case "$d" in "$ROOT_DIR"/*) ;; *) d="$ROOT_DIR$d" ;; esac
  DATA_DIR="${d%/}"
}

# data_dirs_owner: the default data folder belongs to the app with everything in it. In an own folder only what root owns (what this
# script has just created) is handed to the app; the rest keeps its owner and its rights.
data_dirs_owner() {
  local d
  if [ "$DATA_DIR" = "$ROOT_DIR/var/lib/layerholm" ]; then chown -R "$NAME:$NAME" "$DATA_DIR"; chmod 750 "$DATA_DIR"; return 0; fi
  for d in "$DATA_DIR" "$PRINT_DIR" "$DATA_DIR/backups"; do
    [ ! -L "$d" ] && [ "$(stat -c %u "$d")" = 0 ] || continue
    if ! chown "$NAME:$NAME" "$d"; then echo "    WARNUNG: $d lässt sich nicht an den Benutzer $NAME übergeben. Prüfe, ob er dort schreiben darf."; continue; fi
    [ "$d" != "$DATA_DIR" ] || chmod 750 "$d"
  done
}

# own_entry <list> <scope> <type> <name>: is this something Layerholm creates? (data-entries lists; "<name>.tmp" and ".<name>.tmp" count like <name>)
own_entry() {
  local scope type pattern n tmp="${4%.tmp}"
  while IFS=$'\t' read -r scope type pattern || [ -n "$scope" ]; do
    [ "$scope" = "$2" ] && [ "$type" = "$3" ] || continue
    pattern="${pattern%$'\r'}"
    for n in "$4" "$tmp" "${tmp#.}"; do
      # shellcheck disable=SC2254
      case "$n" in $pattern) return 0 ;; esac
    done
  done <<< "$1"
  return 1
}

# remove_own <folder> <scope>: delete what Layerholm created in the folder, then the folder itself if it is empty. Everything else
# stays and the folder is named. Links are removed, never followed.
remove_own() {
  local dir="$1" scope="$2" list="$DATA_LIST_TEXT" e name kind left=""
  [ -d "$dir" ] && [ ! -L "$dir" ] || { [ ! -L "$dir" ] || echo "    $dir ist eine Verknüpfung, ihr Ziel bleibt unberührt."; return 0; }
  for e in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
    [ -e "$e" ] || [ -L "$e" ] || continue
    name="${e##*/}"
    kind=file; [ ! -d "$e" ] || kind=dir
    if [ "$scope" = library ] && [ "$kind" = dir ]; then
      case "$name" in *[!0-9]*) ;; *) rm -rf -- "$e"; continue ;; esac
    fi
    if [ "$kind" = dir ] && own_entry "$list" "$scope" lib "$name"; then remove_own "$e" library
    elif own_entry "$list" "$scope" "$kind" "$name"; then rm -rf -- "$e"
    fi
  done
  rmdir -- "$dir" 2>/dev/null || true
  [ -d "$dir" ] || return 0
  for e in "$dir"/* "$dir"/.[!.]* "$dir"/..?*; do
    [ -e "$e" ] || [ -L "$e" ] || continue
    left="$left ${e##*/}"
  done
  echo "    Der Ordner $dir bleibt, weil darin noch etwas liegt, das nicht von Layerholm stammt:${left:0:200}"
}

# remove_data <keep>: data folder, gateway folder, settings and users; with keep=1 all of it stays
remove_data() {
  local f
  if [ "$1" = 1 ]; then
    echo "    Daten bleiben: $DATA_DIR, $GATEWAY_DIR, $ENV_FILE (Benutzer $NAME und $GW_NAME_NEW bleiben, damit die Dateien ihren Besitzer behalten)"
    # the copies from before the variable rename carry the same secrets as the files themselves (SMB_PASSWORD, gateway key)
    for s in "$SFX_RENAME" "$SFX_ROLLBACK" "$SFX_RENAME_OLD" "$SFX_ROLLBACK_OLD"; do
      for f in "$ENV_FILE$s" "$GATEWAY_DIR/$GW_ENV_OLD$s" "$GATEWAY_DIR/gateway.env$s"; do
        [ -f "$f" ] && echo "    Auch die Kopie bleibt: $f (mit den alten Zugangsdaten; lösche sie, wenn du sie nicht mehr brauchst)"
      done
    done
    return 0
  fi
  DATA_LIST_TEXT="$(cat "${DATA_LIST:-${SRC_DIR:-.}/shared/data-entries.tsv}" "${DATA_LIST_OLD:-${SRC_DIR:-.}/legacy/data-entries-old.tsv}" 2>/dev/null || true)"
  if [ -z "$DATA_LIST_TEXT" ]; then
    echo "    WARNUNG: Die Liste der Layerholm-Dateien fehlt (shared/data-entries.tsv). Die Daten bleiben liegen: $DATA_DIR, $GATEWAY_DIR, $ENV_FILE"; return 0
  fi
  [ -z "$DATA_DIR_REFUSED" ] || echo "    WARNUNG: $DATA_DIR_REFUSED. Dieser Ordner wird nicht angefasst, lösche deine Daten dort selbst."
  local d had="" users=""
  for d in "$DATA_DIR" "$GATEWAY_DIR" "$ENV_FILE"; do if [ -e "$d" ]; then had="$had$d"$'\n'; fi; done
  # only a folder with Layerholm data is emptied; an empty one just goes away
  if [ -f "$DATA_DIR/layerholm.db" ] || [ -d "$DATA_DIR/backups" ] || [ -d "$DATA_DIR/printfiles" ] || { [ -n "${OLD_PRINT_DIR:-}" ] && [ -d "$DATA_DIR/$OLD_PRINT_DIR" ]; }; then
    remove_own "$DATA_DIR" data
  elif [ -d "$DATA_DIR" ]; then
    rmdir -- "$DATA_DIR" 2>/dev/null || echo "    $DATA_DIR enthält keine Layerholm-Daten und bleibt."
  fi
  local g
  for g in "$GATEWAY_DIR" "${ROOT_DIR:-}/var/lib/$GW_NAME_NEW" "${ROOT_DIR:-}/var/lib/$GW_NAME_OLD"; do [ ! -d "$g" ] || remove_own "$g" gateway; done
  rm -f "$ENV_FILE" "$ENV_FILE$SFX_RENAME" "$ENV_FILE$SFX_ROLLBACK" "$ENV_FILE$SFX_RENAME_OLD" "$ENV_FILE$SFX_ROLLBACK_OLD"
  for n in "$GW_NAME_NEW" "$GW_NAME_OLD"; do id "$n" >/dev/null 2>&1 && userdel "$n" 2>/dev/null || true; done
  id "$NAME" >/dev/null 2>&1 && userdel "$NAME" 2>/dev/null || true
  for n in "$NAME" "$GW_NAME_NEW"; do if id "$n" >/dev/null 2>&1; then users="$users $n"; fi; done
  removal_report "$had"
  if [ -z "$users" ]; then echo "    Benutzer $NAME und $GW_NAME_NEW entfernt"; else echo "    Diese Benutzer ließen sich nicht entfernen:$users"; fi
}

# removal_report <paths that were there, one per line>: name what is gone and what is still there
removal_report() {
  local d gone="" left="" def="${ROOT_DIR:-}/var/lib/layerholm"
  while IFS= read -r d; do
    [ -n "$d" ] || continue
    if [ -e "$d" ]; then left="${left:+$left, }$d"; else gone="${gone:+$gone, }$d"; fi
  done <<< "$1"
  echo "    Daten gelöscht: ${gone:-nichts} (mit den Kopien $SFX_RENAME und $SFX_ROLLBACK sowie den alten Endungen $SFX_RENAME_OLD und $SFX_ROLLBACK_OLD)"
  [ -z "$left" ] || echo "    Nicht gelöscht, liegt noch da: $left"
  if [ "$DATA_DIR" != "$def" ] && [ -d "$def" ]; then echo "    Auch der frühere Datenordner $def liegt noch da. Prüfe ihn und lösche ihn selbst."; fi
}

# pkg_installed <package>: is it on this machine?
pkg_installed() { [ -n "$(dpkg-query -W -f='${Status}' "$1" 2>/dev/null | grep 'install ok installed')" ]; }

# rest_packages: the packages this script may have brought that are really there. Caddy only counts when its settings name Layerholm
# (web server or HTTPS set up by Layerholm).
rest_packages() {
  local p all="" purge=""
  for p in nodejs python3 samba smbclient clamav clamav-freshclam tesseract-ocr tesseract-ocr-deu avahi-daemon caddy fonts-dejavu-core curl; do
    pkg_installed "$p" || continue
    [ "$p" != caddy ] || grep -qs layerholm "$CADDYFILE" "$CADDYFILE$SFX_REMOVE" || continue
    all="${all:+$all, }$p"
    case "$p" in nodejs|python3|curl) ;; *) purge="${purge:+$purge }$p" ;; esac
  done
  [ -n "$all" ] || return 0
  echo "  - Pakete: $all"
  [ -z "$purge" ] || echo "    Entfernen:  apt-get purge $purge && apt-get autoremove --purge"
  echo "    (nodejs und python3 nur, wenn kein anderes Programm sie braucht)"
}

# rest_services: services that keep running, and the package source of Node.js, as far as they are there
rest_services() {
  local services=""
  ! pkg_installed clamav-freshclam || services=" clamav-freshclam"
  [ ! -f "${ROOT_DIR:-}/usr/lib/systemd/system/clamav-freshclam-once.timer" ] || services="$services clamav-freshclam-once.timer"
  ! pkg_installed avahi-daemon || services="$services avahi-daemon.socket avahi-daemon"
  if [ -n "$services" ]; then
    echo "  - Dienste laufen weiter, auch wenn nichts mehr zu Layerholm gehört"
    echo "    Anhalten:  systemctl disable --now$services   (entfällt, wenn du die Pakete oben entfernst)"
  fi
  ls "${ROOT_DIR:-}"/etc/apt/sources.list.d/nodesource.* >/dev/null 2>&1 || return 0
  echo "  - Paketquelle für Node.js (NodeSource): /etc/apt/sources.list.d/nodesource.sources, /etc/apt/preferences.d/nodejs, /etc/apt/preferences.d/nsolid und /usr/share/keyrings/nodesource.gpg"
  echo "    Entfernen:  rm -f /etc/apt/sources.list.d/nodesource.* /etc/apt/preferences.d/nodejs /etc/apt/preferences.d/nsolid /usr/share/keyrings/nodesource.gpg && apt-get update"
}

# remove_rest <keep>: what stays on the machine after the removal (packages, backup copies) and how to get rid of it
remove_rest() {
  echo
  echo "Das bleibt auf dem Rechner (das Skript entfernt keine Systempakete):"
  rest_packages
  rest_services
  for f in "$SMB_CONF$SFX_REMOVE" "$CADDYFILE$SFX_REMOVE" "$SMB_CONF$SFX_PRINTFILES" "$SMB_CONF$SFX_REMOVE_OLD" "$CADDYFILE$SFX_REMOVE_OLD" "$SMB_CONF$SFX_PRINTFILES_OLD"; do [ -f "$f" ] && echo "  - Sicherungskopie: $f"; done
  [ "$1" = 1 ] && echo "  - Daten: $DATA_DIR, $GATEWAY_DIR, $ENV_FILE sowie die Kopien $SFX_RENAME und $SFX_ROLLBACK (löschen mit  bash install.sh --remove  ohne --keep-data)"
  [ ! -f "${ROOT_DIR:-}/etc/avahi/avahi-daemon.conf" ] || echo "  - /etc/avahi/avahi-daemon.conf: rlimit-nproc ist auskommentiert (nur im Proxmox-Container nötig)"
  [ ! -f "${ROOT_DIR:-}/etc/clamav/clamd.conf" ] || echo "  - /etc/clamav/clamd.conf: einzelne Werte für den Sofortscan des Gast-Zugangs (falls clamd da war), siehe SECURITY.md"
  [ ! -d "${ROOT_DIR:-}/etc/caddy/certs" ] || echo "  - HTTPS: /etc/caddy/certs und acme.sh unter /root/.acme.sh. Sie gehören zu https-setup.sh und bleiben hier stehen"
}

# remove_app <keep> <yes>: remove Layerholm (bash install.sh --remove [--keep-data] [--yes]); without --yes (or YES=1) the script asks first
remove_app() {
  local keep="$1" yes="$2" answer="" own=""
  data_dir_adopt
  # folders moved by hand are not deleted, but named (read now: the settings file goes away with the data)
  local w p
  for w in PRINTFILES_DIR LIBRARY_DIR; do
    p="$(env_value "$w")"
    case "$p" in ''|"$DATA_DIR"/*) ;; *) own="$own  - Eigener Ordner ($w), bleibt liegen: $p"$'\n' ;; esac
  done
  echo "Layerholm wird entfernt: Dienste, Programm, Samba-Freigabe und Caddyfile von Layerholm."
  if [ "$keep" = 1 ]; then echo "Die Daten in $DATA_DIR bleiben liegen."; else echo "ACHTUNG: auch alle Daten ($DATA_DIR, $GATEWAY_DIR) werden GELÖSCHT. Das geht nicht rückgängig."; fi
  if [ "$yes" != 1 ]; then
    if [ ! -t 0 ]; then echo "Keine Rückfrage möglich (kein Terminal). Mit --yes bestätigen oder zuerst eine Sicherung machen."; return 1; fi
    read -r -p "Wirklich entfernen? Zum Bestätigen „ja“ tippen: " answer || true
    [ "$answer" = "ja" ] || { echo "Abgebrochen, nichts geändert."; return 1; }
  fi
  if command -v recovery_begin >/dev/null 2>&1; then recovery_begin; fi   # a confirmed removal runs to its end (tests extract this region alone)
  remove_services
  remove_samba
  remove_caddy
  remove_data "$keep"
  echo "==> Layerholm entfernt."
  remove_rest "$keep"
  printf '%s' "$own"
}
# ---- End Samba check and removal ------------------------------------------------------------------------------------------

# ---- Update helper --------------------------------------------------------------------------------------------------------
# Optional root helper that installs a signed release when an admin asks for it in the app (helper/update-helper.sh). Set up with
# WITH_UPDATE_HELPER=1; an update without the switch keeps an existing helper and renews it. Remove: --remove-update-helper.
# Files: /usr/local/lib/layerholm, /etc/systemd/system/layerholm-update.path and .service, /var/lib/layerholm-update,
# /var/log/layerholm-update.log
HELPER_DIR="$ROOT_DIR/usr/local/lib/layerholm"
HELPER_STATE="$ROOT_DIR/var/lib/layerholm-update"
HELPER_UNITS="$ROOT_DIR/etc/systemd/system"
HELPER_LOG="$ROOT_DIR/var/log/layerholm-update.log"
HELPER_SWITCHES="NO_SAMBA SMB_FORCE NO_PROXY WITH_PROXY NO_CLAMAV NO_OCR NO_MDNS NO_GATEWAY WITH_GATEWAY WITH_CLAMD PROBE_SECONDS STABLE_SECONDS GATEWAY_PROBE_SECONDS"
helper_present() { [ -f "$HELPER_DIR/update-helper.sh" ]; }
# helper_data_dir: data folder of the app without ROOT_DIR (settings file wins), only simple characters (it goes into a unit file)
helper_data_dir() {
  local d
  d="$(env_value DATA_DIR)"; [ -n "$d" ] || d="${DATA_DIR#"$ROOT_DIR"}"
  case "$d" in /*) ;; *) return 1 ;; esac
  case "$d" in *[!A-Za-z0-9_./-]*) return 1 ;; esac
  printf '%s' "$d"
}
# helper_options <data folder>: the choices of this run; the helper starts the next install.sh with the same ones
helper_options() {
  local n v
  echo "DATA_DIR=$1"
  for n in $HELPER_SWITCHES; do
    v="${!n:-}"
    case "$v" in ''|*[!0-9]*) continue ;; esac
    echo "$n=$v"
  done
}
# helper_put <mode> <target>: file from standard input, replaced in one step (the running helper keeps reading the old one)
helper_put() { cat > "$2.new" && chmod "$1" "$2.new" && mv -f "$2.new" "$2"; }
# helper_has_key <file>: is there a public key line?
helper_has_key() { grep -qE '^[^#[:space:]]' "$1" 2>/dev/null; }
helper_install() {
  local src="$SRC_DIR/helper" data key=false
  if [ ! -f "$src/update-helper.sh" ]; then echo "    Hinweis: Dieses Paket enthält keinen Update-Helfer."; return 1; fi
  if ! command -v ssh-keygen >/dev/null 2>&1 && ! apt-get install -y -qq openssh-client >/dev/null; then
    echo "    WARNUNG: openssh-client lässt sich nicht installieren, der Update-Helfer wird nicht eingerichtet."; return 1
  fi
  if ! data="$(helper_data_dir)"; then echo "    WARNUNG: DATA_DIR enthält ungewöhnliche Zeichen, der Update-Helfer wird nicht eingerichtet."; return 1; fi
  install -d -m 755 "$HELPER_DIR" "$HELPER_STATE" "$HELPER_UNITS" || return 1
  # without the test hooks: an installed helper cannot be redirected to another source
  sed '/^# >>> test hooks$/,/^# <<< test hooks$/d' "$src/update-helper.sh" | helper_put 755 "$HELPER_DIR/update-helper.sh" || return 1
  # a package without a key never takes the key away
  if helper_has_key "$src/release-signers" || [ ! -f "$HELPER_DIR/release-signers" ]; then helper_put 644 "$HELPER_DIR/release-signers" < "$src/release-signers" || return 1; fi
  helper_options "$data" | helper_put 644 "$HELPER_DIR/install-options" || return 1
  helper_put 644 "$HELPER_UNITS/layerholm-update.service" < "$src/layerholm-update.service" || return 1
  sed "s#@REQUEST@#$data/update-request#" "$src/layerholm-update.path" | helper_put 644 "$HELPER_UNITS/layerholm-update.path" || return 1
  if helper_has_key "$HELPER_DIR/release-signers"; then key=true; fi
  printf '{"protocol":1,"key":%s}\n' "$key" | helper_put 644 "$HELPER_STATE/helper.json" || return 1
  systemctl daemon-reload
  if ! systemctl enable --now layerholm-update.path >/dev/null 2>&1; then echo "    WARNUNG: layerholm-update.path startet nicht (systemctl status layerholm-update.path)."; return 1; fi
  systemctl try-restart layerholm-update.path >/dev/null 2>&1 || true   # a running one would keep watching the former data folder
  if [ "$key" = true ]; then echo "    Update-Helfer eingerichtet. In der App einschalten unter Einstellungen › Funktionen."
  else echo "    Update-Helfer eingerichtet, aber ohne öffentlichen Schlüssel: Er spielt nichts ein. Die App zeigt nur den Befehl."; fi
}
helper_remove() {
  local data
  data="$(helper_data_dir || true)"
  systemctl disable --now layerholm-update.path >/dev/null 2>&1 || true
  rm -f "$HELPER_UNITS/layerholm-update.path" "$HELPER_UNITS/layerholm-update.service"
  rm -rf "${HELPER_DIR:?}" "${HELPER_STATE:?}"
  [ -z "$data" ] || rm -f "$ROOT_DIR$data/update-request" "$ROOT_DIR$data/update-request.taken" 2>/dev/null || true
  systemctl daemon-reload 2>/dev/null || true
}
# ---- End update helper ----------------------------------------------------------------------------------------------------

# Runs on Debian 12/13, Ubuntu 22.04/24.04 and Raspberry Pi OS (64 bit) – as a Proxmox container, VM or own machine.
# Optional:  NO_SAMBA=1 bash layerholm/install.sh   (set up no network share; if port 445 is taken, it is skipped by itself, SMB_FORCE=1 forces it)
#            WITH_PROXY=1 bash layerholm/install.sh  (Caddy as web server in front: call without :3000 – only if no web server/reverse proxy of its
#                                                     own runs on the machine yet)
#            NO_CLAMAV=1 bash layerholm/install.sh  (no virus scanner – guest uploads stay unchecked then)
#                       NO_GATEWAY=1 bash layerholm/install.sh  (set up no guest gateway)
#            WITH_GATEWAY=1 bash layerholm/install.sh  (switch the guest gateway on right at the first setup; otherwise off by default)
#            WITH_CLAMD=1 bash layerholm/install.sh  (clamav-daemon for the instant scan of the gateway: calmly about 1 GB of memory, briefly up to 2 GB at the signature update)
#            WITH_UPDATE_HELPER=1 bash layerholm/install.sh  (helper that installs signed updates on a click in the app; off by default)
#            NO_OCR=1 bash layerholm/install.sh     (no text recognition – photos of purchase receipts are not read then)
# A reverse proxy (Caddy, Nginx, Traefik …) belongs at system level, not in the app. So install.sh sets up
# Caddy only on request. If Caddy was set up by install.sh earlier, it stays at updates.
# NO_PROXY=1 (old spelling) still switches it off.
NO_SAMBA="${NO_SAMBA:-0}"
NO_PROXY="${NO_PROXY:-0}"
WITH_PROXY="${WITH_PROXY:-0}"
# earlier installation with our Caddy → keep setting it up at updates so the address does not change
CADDYFILE="$ROOT_DIR/etc/caddy/Caddyfile"
if [ -f "$CADDYFILE" ] && grep -q "layerholm-proxy" "$CADDYFILE"; then WITH_PROXY=1; fi
if [ "$NO_PROXY" = "1" ]; then WITH_PROXY=0; fi
NO_CLAMAV="${NO_CLAMAV:-0}"
NO_OCR="${NO_OCR:-0}"   # NO_OCR=1: no Tesseract (text recognition for photos of purchase receipts)
NO_MDNS="${NO_MDNS:-0}"   # NO_MDNS=1: no avahi (name <machine>.local in the home network)
if ! command -v apt-get >/dev/null 2>&1; then
  echo "Dieses Skript braucht ein Debian-, Ubuntu- oder Raspberry-Pi-OS-System (apt)."
  echo "Auf anderen Systemen (Synology, QNAP, Unraid, TrueNAS, Windows, Mac) Layerholm mit Docker starten. Siehe Einrichtung, Kapitel „Ohne Proxmox“."
  exit 1
fi
if [ ! -d /run/systemd/system ]; then
  echo "systemd läuft nicht (z. B. WSL ohne systemd oder ein Docker-Container). Bitte stattdessen Docker nehmen."
  exit 1
fi
# Switches (R32 E1a): --rollback, --remove, --keep-data, --yes. The old names (table legacy/aliases-p1.tsv, kind flag) still work for now,
# the script then names the new name and notes the use for More > Status.
ARGS_NEW=()
for ARG in "$@"; do
  NEW_ARG="$(alias_new flag "$ARG")"
  if [ "$NEW_ARG" != "$ARG" ]; then
    echo "Hinweis: Der Schalter $ARG ist veraltet, bitte $NEW_ARG verwenden (der alte Name gilt vorerst weiter)."
    legacy_name_note "$ARG" "$NEW_ARG"
  fi
  ARGS_NEW+=("$NEW_ARG")
done
set -- "${ARGS_NEW[@]+"${ARGS_NEW[@]}"}"
# Rollback without reinstalling:  bash layerholm/install.sh --rollback [--yes]   (swaps for the previous version, only after an update)
if [ "${1:-}" = "--rollback" ]; then
  healthy_target_read
  data_dir_adopt
  restore_previous "${HEALTH_PORT:-3000}" "$([ "${2:-}" = "--yes" ] && echo 1 || echo 0)"
  output_close
  exit 0
fi
# Remove only the update helper:  bash layerholm/install.sh --remove-update-helper
if [ "${1:-}" = "--remove-update-helper" ]; then
  if command -v recovery_begin >/dev/null 2>&1; then recovery_begin; fi   # tests run this block alone
  helper_remove; rm -f "$HELPER_LOG"
  echo "==> Update-Helfer entfernt. Layerholm läuft weiter, Updates spielst du wieder von Hand ein."
  if command -v output_close >/dev/null 2>&1; then output_close; fi
  exit 0
fi
# Remove:  bash layerholm/install.sh --remove [--keep-data] [--yes]   (without --yes the script asks before deleting; YES=1 works too)
if [ "${1:-}" = "--remove" ]; then
  KEEP_DATA=0; YES_ANSWER="${YES:-0}"
  for ARG in "${@:2}"; do
    case "$ARG" in
      --keep-data) KEEP_DATA=1 ;;
      --yes) YES_ANSWER=1 ;;
      *) echo "Unbekannte Angabe: $ARG  (erlaubt: --keep-data, --yes)"; exit 2 ;;
    esac
  done
  remove_app "$KEEP_DATA" "$YES_ANSWER" || exit 1
  output_close
  exit 0
fi
case "$(uname -m)" in
  armv6l|armv7l) echo "32-Bit-System erkannt ($(uname -m)). Node.js 24 gibt es dafür nicht. Bitte Raspberry Pi OS (64 Bit) installieren (Raspberry Pi 3, 4, 5)."; exit 1 ;;
esac
data_dir_install
gw_names_set "$GATEWAY_NAME"   # the key copy of the app lies in its data folder

echo "==> Pakete prüfen"
apt-get update -qq
apt-get install -y -qq curl ca-certificates >/dev/null
# Python for the order mail recognition (ai/extract_order.py, standard library only)
if ! command -v python3 >/dev/null 2>&1; then
  echo "==> Python 3 installieren (für Bestellmails)"
  apt-get install -y -qq python3 >/dev/null
fi
echo "    $(python3 --version)"

NODE_MAJOR=0
if command -v node >/dev/null 2>&1; then NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"; fi
if [ "$NODE_MAJOR" -lt 24 ]; then
  echo "==> Node.js 24 installieren (NodeSource)"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
echo "    Node $(node -v)"

echo "==> Benutzer und Ordner"
DATA_DIR_BEFORE="$(data_dir_before)"   # before the service file is written again
id "$NAME" >/dev/null 2>&1 || useradd --system --home-dir "$DATA_DIR" --shell /usr/sbin/nologin "$NAME"
# R32 stage 2: folders in the data folder have English names (old print files name → printfiles, old library name → library, …). The share and the
# write paths of the service need the folder here already; the app renames the others at start (lib/core/data-names.js).
# Only if the new name is missing (or holds only empty folders); if both are there, the old one stays and a warning is given.
# data_dirs_rename <old> <new>: 0 = renamed or nothing to do, 1 = folder stays in use under the old name
data_dirs_rename() {
  local old="$DATA_DIR/$1" new="$DATA_DIR/$2"
  [ -d "$old" ] && [ ! -L "$old" ] || return 0
  # an empty new folder created beforehand (also with empty subfolders, like lib/core/data-names.js) gives way to the old one
  if [ -d "$new" ] && [ ! -L "$new" ]; then find "$new" -depth -type d -empty -delete 2>/dev/null || true; fi
  if [ -e "$new" ] || [ -L "$new" ]; then
    echo "WARNUNG: $old und $new liegen beide da. Es gilt $2; $1 bleibt unberührt stehen (nicht gemischt). Prüfe von Hand, ob dort noch etwas fehlt."
    return 0
  fi
  systemctl stop "$NAME" 2>/dev/null || true
  if mv "$old" "$new" 2>/dev/null; then echo "    Datenordner: $1 heißt jetzt $2"; return 0; fi
  echo "    Hinweis: $old lässt sich nicht umbenennen (eingehängt?). Er bleibt in Gebrauch; hänge ihn künftig als $new ein."
  return 1
}
# ---- Rename data folders (f12d3-1 / bt12d3-1) ----
# data_dirs_prepare: rename the data folders, create the print folder and follow the saved default path. It stops the service, so it runs only
# after the trial start of the new version has passed (a failed trial must leave the running version untouched) and, in an update, after the
# swap of the program files (a later rollback then goes through roll_back, which gives the folders their old names back).
data_dirs_prepare() {
  PRINT_DIR="$DATA_DIR/printfiles"
  if [ -n "$OLD_PRINT_DIR" ]; then data_dirs_rename "$OLD_PRINT_DIR" printfiles || PRINT_DIR="$DATA_DIR/$OLD_PRINT_DIR"; fi
  if [ -n "$OLD_LIB_DIR" ]; then data_dirs_rename "$OLD_LIB_DIR" library || true; fi
  mkdir -p "$DATA_DIR" "$PRINT_DIR" "$DATA_DIR/backups"
  # also move saved default paths in the settings file (exactly the old default only; own paths stay)
  if [ -n "$OLD_PRINT_DIR" ] && [ -f "$ENV_FILE" ] && [ "$PRINT_DIR" = "$DATA_DIR/printfiles" ]; then
    sed -i "s#^\(PRINTFILES_DIR=\)\(\"\?\)$DATA_DIR/$OLD_PRINT_DIR\(\"\?\)\$#\1\2$PRINT_DIR\3#" "$ENV_FILE" || true
  fi
}
# ---- End rename data folders ----
mkdir -p "$APP_DIR" "$DATA_DIR"
if [ "$SRC_DIR" != "$APP_DIR" ]; then
  # check run 9, BT9d-06: first copy completely to the new-version folder (source incomplete or disk full → abort, the old
  # version keeps running), then stop and swap. If the swap fails, the trap brings the old version back and starts it.
  for PART in server.js package.json public lib ai shared legacy LICENSE THIRD-PARTY.md; do
    [ -e "$SRC_DIR/$PART" ] || { echo "FEHLER: $SRC_DIR/$PART fehlt. Update abgebrochen, die bisherige Fassung läuft weiter."; exit 1; }
  done
  folder_names_adopt
  # rest of an aborted update (D2, bt2d2-01/a2bd2-8): if an .old is still there, it is the last good version. It is
  # brought back first and never deleted.
  if [ -n "$(ls -A "$OLD_DIR" 2>/dev/null)" ]; then
    echo "==> Rest eines abgebrochenen Updates gefunden. Die bisherige Fassung wird zurückgeholt"
    stop_allowed || { echo "FEHLER: Layerholm lässt sich gerade nicht anhalten (Druck läuft oder keine Antwort). Nichts geändert."; exit 3; }
    # if anything aborts from here on (pre-check, copying, signal), the service must run again – it is stopped from now on (D3, bt3d3-02)
    change_begin start
    systemctl stop "$NAME" 2>/dev/null || true
    REST_FETCHED=1
    swap_new_out
    for PART in $SWAP_ITEMS; do if [ -e "$OLD_DIR/$PART" ]; then old_restore "$PART"; fi; done
  fi
  # The package may come without a gateway (older packages): then the existing gateway stays untouched
  [ -d "$SRC_DIR/$GW_FOLDER_OLD" ] || [ -d "$SRC_DIR/gateway" ] || SWAP_ITEMS="${SWAP_ITEMS% $GW_FOLDER_OLD gateway}"
  rm -rf "$NEW_DIR" "$OLD_DIR"
  # space first (bt13-3): the copy next to the program (with 30 MB to spare) and the backup of the database before the update (20 MB to spare).
  # A full disk would leave the running app unable to write (no login).
  no_space=""
  need=$(($(du -sk "$SRC_DIR" | cut -f1) + 30720)); free="$(df -Pk "$(dirname "$APP_DIR")" 2>/dev/null | awk 'NR==2 {print $4}')" || free=""
  case "$free" in ''|*[!0-9]*) ;; *) [ "$free" -ge "$need" ] || no_space="neben $APP_DIR: $((free / 1024)) MB frei, gebraucht $((need / 1024)) MB" ;; esac
  live_data="$DATA_DIR"
  if command -v data_dir_adopt >/dev/null 2>&1; then live_data="$(data_dir_adopt; printf '%s' "$DATA_DIR")"; fi
  need=$((20480 + $(du -sk "$live_data/layerholm.db" 2>/dev/null | cut -f1 || echo 0))); free="$(df -Pk "$live_data" 2>/dev/null | awk 'NR==2 {print $4}')" || free=""
  case "$free" in ''|*[!0-9]*) ;; *) [ "$free" -ge "$need" ] || no_space="in $live_data: $((free / 1024)) MB frei, gebraucht $((need / 1024)) MB" ;; esac
  if [ -n "$no_space" ] || ! { mkdir -p "$NEW_DIR" "$OLD_DIR" &&
    cp -r "$SRC_DIR/server.js" "$SRC_DIR/package.json" "$SRC_DIR/public" "$SRC_DIR/lib" "$SRC_DIR/ai" "$SRC_DIR/shared" "$SRC_DIR/legacy" "$SRC_DIR/LICENSE" "$SRC_DIR/THIRD-PARTY.md" "$NEW_DIR/" &&
    { [ ! -f "$SRC_DIR/CHANGELOG.md" ] || cp "$SRC_DIR/CHANGELOG.md" "$NEW_DIR/"; } &&
    # version: the file of the package, for a clone or source ZIP from Git or the content (lib/core/version.js)
    { if [ -f "$SRC_DIR/lib/core/version.js" ]; then node "$SRC_DIR/lib/core/version.js" "$SRC_DIR" > "$NEW_DIR/VERSION" || rm -f "$NEW_DIR/VERSION"
      else [ ! -f "$SRC_DIR/VERSION" ] || cp "$SRC_DIR/VERSION" "$NEW_DIR/"; fi; } &&
    { [ ! -d "$SRC_DIR/scale-kit" ] || cp -r "$SRC_DIR/scale-kit" "$NEW_DIR/"; } &&   # scale files (only in the package, not in the clone)
    { [ ! -d "$SRC_DIR/$GW_FOLDER_OLD" ] || cp -r "$SRC_DIR/$GW_FOLDER_OLD" "$NEW_DIR/"; } &&
    { [ ! -d "$SRC_DIR/gateway" ] || cp -r "$SRC_DIR/gateway" "$NEW_DIR/"; }; }; then
    rm -rf "$NEW_DIR" "$OLD_DIR"; previous_hand_back
    echo "FEHLER: Zu wenig Speicherplatz für das Update${no_space:+ ($no_space)}. Nichts wurde ausgetauscht, Layerholm läuft mit der bisherigen Fassung. Schaffe Platz und starte  bash layerholm/install.sh  erneut."
    exit 1
  fi
  # pre-check (BT10-03): the new version starts briefly on a free port, the current one keeps running meanwhile
  echo "==> Neue Fassung probeweise starten"
  if ! preflight "$NEW_DIR" || { { [ -d "$NEW_DIR/gateway" ] || [ -d "$NEW_DIR/$GW_FOLDER_OLD" ]; } && [ "${NO_GATEWAY:-0}" != 1 ] && gateway_on "$(gateway_value GATEWAY_ENABLED)" && ! gateway_preflight "$NEW_DIR/$([ -d "$NEW_DIR/gateway" ] && echo gateway || echo "$GW_FOLDER_OLD")"; }; then
    if [ "${REST_FETCHED:-0}" = "1" ]; then
      echo "FEHLER: Die neue Fassung startet nicht. Update abgebrochen, die bisherige Fassung wird wieder gestartet."
    else
      echo "FEHLER: Die neue Fassung startet nicht. Update abgebrochen, die bisherige Fassung läuft weiter."
    fi
    rm -rf "$NEW_DIR" "$OLD_DIR"
    previous_hand_back
    exit 1
  fi
  if [ "${REST_FETCHED:-0}" != 1 ] && ! stop_allowed; then
    echo "FEHLER: Layerholm lässt sich gerade nicht anhalten (Druck läuft oder keine Antwort). Nichts geändert."
    rm -rf "$NEW_DIR" "$OLD_DIR"; previous_hand_back
    exit 3
  fi
  # stop: the old process loads modules at run time and would otherwise get half old, half new files (check run 9, BT9-09);
  # started further below (systemctl restart)
  if [ -n "$(gw_folder)" ] && systemctl is-active --quiet "$(gw_service)" 2>/dev/null; then GATEWAY_RAN=1; fi
  change_begin start
  [ -n "$(gw_folder)" ] && gw_stop
  systemctl stop "$NAME" 2>/dev/null || true
  UNDO=swap
  for PART in $SWAP_ITEMS; do if [ -e "$APP_DIR/$PART" ]; then mv "$APP_DIR/$PART" "$OLD_DIR/"; fi; done
  if [ -n "$(ls -A "$OLD_DIR")" ]; then printf '%s\n' "$SWAP_ITEMS" > "$OLD_DIR/.moved"; fi   # all old parts are away (swap_new_out)
  for PART in $SWAP_ITEMS; do if [ -e "$NEW_DIR/$PART" ]; then mv "$NEW_DIR/$PART" "$APP_DIR/"; fi; done
  UPDATE_RUNNING=1; UNDO=""; trap abort_rollback HUP TERM INT
  # if anything still aborts from here (Samba, smb.conf, apt), the service would not start again (check run 9, BT9e-01) and the new
  # version ran unchecked (D3, bt3d3-03): when the script ends – no matter how – end_check starts it and checks it as after
  # the update; .old stays until after the check
  trap end_check EXIT
  rm -rf "$NEW_DIR"
  data_dirs_prepare
else
  if [ -n "$(gw_folder)" ] && systemctl is-active --quiet "$(gw_service)" 2>/dev/null; then GATEWAY_RAN=1; fi
  change_begin start   # in place there is nothing to swap, but the folder renaming and the gateway stop services
  data_dirs_prepare
fi
chown -R root:root "$APP_DIR"
data_dirs_owner
user_home_follow
[ -L "$PRINT_DIR" ] || chmod 775 "$PRINT_DIR"   # chmod follows links: the folder belongs to the app, which must not steer root

if [ ! -f "$ENV_FILE" ]; then
  cat > "$ENV_FILE" <<EOF
# Settings for Layerholm – after a change: systemctl restart layerholm
PORT=3000
DATA_DIR=$DATA_DIR
# Optional: password protection (user name does not matter, only the password counts)
# APP_PASSWORD=your-password
EOF
  chmod 600 "$ENV_FILE"
fi
# Rights of the settings file (it holds SMB_PASSWORD and credentials): at most 0640, never writable for the group, nothing for others (R31)
[ -L "$ENV_FILE" ] || chmod g-w,o-rwx "$ENV_FILE"
env_file_rewrite "$ENV_FILE"   # old names of the environment variables to the new ones (the value stays, a copy next to it)
own_dirs_note

# Font for PDF invoices (ZUGFeRD/PDF-A needs an embedded font; DejaVu, free license)
if [ ! -f /usr/share/fonts/truetype/dejavu/DejaVuSans.ttf ]; then
  apt-get install -y -qq fonts-dejavu-core >/dev/null || echo "    DejaVu-Schrift nicht installierbar. PDF-Rechnungen gehen dann nicht (XRechnung schon)"
fi

# smbclient: backup copy to a NAS / a Windows share (Settings > Backup)
if ! command -v smbclient >/dev/null 2>&1; then
  apt-get install -y -qq smbclient >/dev/null || echo "    smbclient nicht installierbar, Kopie aufs NAS nur in einen eingehängten Ordner"
fi
SMB_PW=""
if [ "$NO_SAMBA" = "1" ]; then
  echo "==> Netzwerkfreigabe übersprungen (NO_SAMBA=1). Druckdateien liegen in $PRINT_DIR"
elif smb_foreign_taken; then
  echo "==> Netzwerkfreigabe übersprungen: Auf diesem Rechner lauscht schon ein SMB-Server (Port 445). Eine zweite Freigabe gäbe zwei SMB-Server und zwei Benutzerdatenbanken."
  echo "    Gib den Druckordner $PRINT_DIR über den vorhandenen Server frei oder binde den Ordner deines NAS dort ein (Bind-Mount nach $PRINT_DIR)."
  echo "    Trotzdem eine eigene Freigabe einrichten:  SMB_FORCE=1 bash layerholm/install.sh   (ohne Freigabe dauerhaft:  NO_SAMBA=1)"
else
echo "==> Netzwerkfreigabe für Druckdateien (Samba)"
if ! command -v smbd >/dev/null 2>&1; then
  apt-get install -y -qq samba >/dev/null
fi
id druck >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin druck
if ! grep -q '^SMB_PASSWORD=' "$ENV_FILE"; then
  SMB_PW="$(head -c 48 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | cut -c1-12)"
  printf '\n# Passwort für die Freigabe \\\\%s\\druckdateien (Benutzer: druck)\nSMB_PASSWORD=%s\n' "$(hostname -I | awk '{print $1}')" "$SMB_PW" >> "$ENV_FILE"
fi
SMB_PW="$(grep -E '^SMB_PASSWORD=' "$ENV_FILE" | cut -d= -f2-)"
(echo "$SMB_PW"; echo "$SMB_PW") | smbpasswd -s -a druck >/dev/null
smbpasswd -e druck >/dev/null
if ! grep -q '^\[druckdateien\]' "$SMB_CONF"; then
  mkdir -p "$(dirname "$SMB_CONF")"
  cat >> "$SMB_CONF" <<EOF

[druckdateien]
   comment = Druckdateien für Layerholm (.gcode.3mf)
   path = $PRINT_DIR
   valid users = druck
   force user = $NAME
   force group = $NAME
   read only = no
   browseable = yes
   create mask = 0664
   directory mask = 0775
EOF
fi
systemctl enable smbd >/dev/null 2>&1 || true
systemctl restart smbd
fi
# existing share (also with NO_SAMBA=1): the path follows the folder the app uses
smb_path_follow

if [ "$NO_CLAMAV" != 1 ] || [ "$WITH_CLAMD" = 1 ]; then clamav_memory; fi   # before any ClamAV package is installed
gateway_setup || echo "WARNUNG: Der Gast-Zugang konnte nicht vollständig eingerichtet werden. Die App wird trotzdem eingerichtet (bash install.sh erneut ausführen)."

echo "==> Dienst einrichten"
# copy and file are written beside their place and renamed: a full disk or an abort never leaves half a service file (the way back needs both)
if [ -f "$UNIT_FILE" ]; then cp -p "$UNIT_FILE" "$UNIT_OLD.new"; mv -f "$UNIT_OLD.new" "$UNIT_OLD"; fi
# Write paths of the app (D6, bt11-11): the data folder, the print folder (and so the Samba share) and a print or library folder
# moved by hand, from the settings file. With "-" in front: if a folder is missing, the service starts anyway.
# Paths with spaces do not work in ReadWritePaths without escaping and are skipped with a note.
# /mnt and /media: mounted drives and NAS shares that one chooses in the interface as backup or receipt folder (bk2-2)
WRITE_PATHS="-/mnt -/media"
for P in "$PRINT_DIR" "$DATA_DIR"; do
  case "$P" in
    *[[:space:]]*) echo "    Hinweis: „$P“ enthält ein Leerzeichen. Liegt der Ordner außerhalb von /mnt und /media, trage ihn unter ReadWritePaths ein." ;;
    *) WRITE_PATHS="-$P $WRITE_PATHS" ;;
  esac
done
for W in PRINTFILES_DIR LIBRARY_DIR; do
  P="$(env_value "$W")"
  case "$P" in
    "") ;;
    *[[:space:]]*) echo "    Hinweis: $W enthält ein Leerzeichen. Den Ordner in der Dienstdatei von Hand unter ReadWritePaths eintragen." ;;
    /*) WRITE_PATHS="$WRITE_PATHS -$P" ;;
  esac
done
cat > "$UNIT_FILE.new" <<EOF
[Unit]
Description=Layerholm
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=$ENV_FILE
Environment=PYTHONDONTWRITEBYTECODE=1
ExecStart=/usr/bin/node --disable-warning=ExperimentalWarning $APP_DIR/server.js
WorkingDirectory=$APP_DIR
User=$NAME
Group=$NAME
Restart=on-failure
RestartSec=3
# Hardening (D6): no privilege gain, system and home read-only, kernel and personality locked. Deliberately not set:
# PrivateDevices (USB, camera), RestrictAddressFamilies and IPAddressDeny (printers in the LAN), CapabilityBoundingSet (ping, mDNS).
# Runs like this on Debian 12 in the Proxmox container. Check with:  systemd-analyze security layerholm
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=$WRITE_PATHS
PrivateTmp=true
ProtectKernelTunables=true
ProtectKernelModules=true
ProtectKernelLogs=true
RestrictSUIDSGID=true
LockPersonality=true

[Install]
WantedBy=multi-user.target
EOF
mv -f "$UNIT_FILE.new" "$UNIT_FILE"

systemctl daemon-reload
systemctl enable "$NAME" >/dev/null 2>&1
systemctl restart "$NAME"
UNDO=""   # from here the start check below decides
# Only now does the update count as successful (BT10-01): if the new version does not run, the previous one comes back and the script ends with 1.
# The previous version then stays as the previous-version folder of $APP_DIR (bash install.sh --rollback).
healthy_target_read
echo "==> Warten, bis Layerholm läuft (bis zu ${PROBE_SECONDS} s, danach ${STABLE_SECONDS} s Beobachtung)"
after_start "${HEALTH_PORT:-3000}"
# Only after the new version has proven to run: set up or renew the update helper
if [ "${WITH_UPDATE_HELPER:-0}" = 1 ] || helper_present; then
  echo "==> Update-Helfer"
  helper_install || echo "    WARNUNG: Der Update-Helfer ist nicht eingerichtet. Layerholm läuft trotzdem."
fi

# ---- Virus scanner ----------------------------------------------------------------------------------------------------------
# For files that guests upload with print wishes. freshclam (signatures, about 300 MB, then it asks regularly) only runs once
# somebody needs the scanner: the guest gateway is or gets switched on, or clamd is asked for. The service file of the gateway
# wants clamav-freshclam, so switching the gateway on later starts it too. Debian 13 adds a timer that runs freshclam once a day.
CLAMAV_UNITS="clamav-freshclam clamav-freshclam-once.timer"
# clamav_wanted: 0 if the signatures are needed now
clamav_wanted() {
  [ "$WITH_CLAMD" = 1 ] && return 0
  [ "$NO_GATEWAY" != 1 ] && [ "$WITH_GATEWAY" = 1 ] && return 0
  gateway_on "$(gateway_value GATEWAY_ENABLED)"
}

# clamav_install: the Debian package starts freshclam by itself. Is the scanner not needed, a package that is new here gets its
# service masked for the installation and disabled afterwards. A package that was there before is left as it is.
clamav_install() {
  local new=0 wanted=0 unit
  command -v freshclam >/dev/null 2>&1 || new=1
  if clamav_wanted; then wanted=1; fi
  if [ "$wanted" = 1 ]; then echo "==> Virenscanner (ClamAV) für Gast-Uploads. Signaturen laden im Hintergrund (ca. 300 MB)"
  else
    echo "==> Virenscanner (ClamAV) für Gast-Uploads"
    if [ "$new" = 1 ]; then for unit in $CLAMAV_UNITS; do systemctl mask --runtime "$unit" >/dev/null 2>&1 || true; done; fi
  fi
  apt-get install -y -qq clamav clamav-freshclam >/dev/null 2>&1 || echo "    ClamAV nicht installierbar. Gast-Uploads bleiben ungeprüft"
  if [ "$wanted" = 1 ]; then systemctl enable --now clamav-freshclam >/dev/null 2>&1 || true; return 0; fi
  [ "$new" = 1 ] || return 0
  for unit in $CLAMAV_UNITS; do
    systemctl unmask --runtime "$unit" >/dev/null 2>&1 || true
    systemctl disable --now "$unit" >/dev/null 2>&1 || true
  done
  echo "    Signaturen lädt ClamAV erst mit dem Gast-Zugang. Vorher einschalten: systemctl enable --now clamav-freshclam"
}
# ---- End virus scanner ------------------------------------------------------------------------------------------------------

if [ "$NO_CLAMAV" = "1" ]; then
  echo "==> Virenscanner übersprungen (NO_CLAMAV=1)"
else
  clamav_install
fi

# Text recognition: reads purchase date, merchant and amount from photos and scanned receipts too (PDFs with text work without)
if [ "$NO_OCR" = "1" ]; then
  echo "==> Texterkennung übersprungen (NO_OCR=1)"
else
  echo "==> Texterkennung (Tesseract, Deutsch) für Fotos von Kaufbelegen"
  apt-get install -y -qq tesseract-ocr tesseract-ocr-deu >/dev/null 2>&1 || echo "    Tesseract nicht installierbar. Fotos von Belegen werden dann nicht ausgelesen (PDFs schon)"
fi

# Name in the home network without router settings: <machine name>.local (mDNS/Bonjour) – phone, Windows, Mac find it by themselves
if [ "$NO_MDNS" = "1" ]; then
  echo "==> mDNS übersprungen (NO_MDNS=1)"
else
  echo "==> Name im Heimnetz: http://$(hostname).local"
  if ! command -v avahi-daemon >/dev/null 2>&1; then
    apt-get install -y -qq avahi-daemon >/dev/null 2>&1 || echo "    avahi-daemon nicht installierbar, dann über die IP-Adresse aufrufen"
  fi
  # in Proxmox containers (LXC) avahi otherwise aborts with "Too many processes"
  if [ -f /etc/avahi/avahi-daemon.conf ]; then sed -i 's/^rlimit-nproc=/#rlimit-nproc=/' /etc/avahi/avahi-daemon.conf; fi
  systemctl enable avahi-daemon >/dev/null 2>&1 || true
  systemctl restart avahi-daemon >/dev/null 2>&1 || true
fi

# ---- Port of the app in the Caddyfile ----
# The Caddyfile is written only once. Its own blocks (this script and https-setup.sh) follow the port as long as they name the port it wrote
# (line "layerholm-app-port", before that the default 3000); an own target stays and is named.
# caddy_blocks <old port> <new port>: print the Caddyfile with the new port; status 3 = a block of Layerholm names another target
caddy_blocks() {
  awk -v was="$1" -v new="$2" '/^# layerholm-app-port:/ { next }
    /^# layerholm-https[a-z-]*-start/ { https = 1 } /^# layerholm-https[a-z-]*-end/ { https = 0 }
    /^[^ \t#].*\{[ \t\r]*$/ { ours = ($0 ~ /^(http:\/\/layerholm\.home|:80 )/) }
    (ours || https) && $1 == "reverse_proxy" {
      if ($2 == "127.0.0.1:" was) sub(/127\.0\.0\.1:[0-9]+/, "127.0.0.1:" new)
      if ($2 != "127.0.0.1:" new) other = 1
    }
    /^\}/ { ours = 0 } { print } END { exit other ? 3 : 0 }' "$CADDYFILE"
}
# caddy_port_follow <port of the app>
caddy_port_follow() {
  local was work rc=0
  grep -q 'layerholm-proxy' "$CADDYFILE" 2>/dev/null || return 0
  was="$(sed -n 's/^# layerholm-app-port: \([0-9]*\).*/\1/p' "$CADDYFILE" | head -n 1)"
  work="$(mktemp)"
  caddy_blocks "${was:-3000}" "$1" > "$work" || rc=$?
  if [ "$rc" = 3 ]; then
    echo "    WARNUNG: In $CADDYFILE leitet Layerholm nicht auf Port $1 weiter. Trage dort „reverse_proxy 127.0.0.1:$1“ ein und starte: systemctl reload caddy"
    [ -z "$was" ] || sed -i "1a # layerholm-app-port: $was" "$work"
  elif [ "$rc" = 0 ]; then sed -i "1a # layerholm-app-port: $1" "$work"
  fi
  if { [ "$rc" = 0 ] || [ "$rc" = 3 ]; } && [ -s "$work" ]; then cat "$work" > "$CADDYFILE"; fi
  rm -f "$work"
}
# ---- End port in the Caddyfile ----
PROXY_OK=0
if [ "$WITH_PROXY" != "1" ]; then
  echo "==> Kein Webserver davor (Caddy nur mit WITH_PROXY=1). App unter Port 3000"
elif ! command -v caddy >/dev/null 2>&1 && [ -n "$(ss -ltnH 2>/dev/null | awk '{print $4}' | grep -E '(^|:)80$')" ]; then
  echo "==> Port 80 ist schon belegt (z. B. Pi-hole oder ein anderer Webserver). Caddy wird nicht eingerichtet, App unter Port 3000"
else
echo "==> Proxy (Caddy): App ohne Portnummer unter http://$(hostname).local"
if ! command -v caddy >/dev/null 2>&1; then
  apt-get install -y -qq caddy >/dev/null || echo "    Caddy nicht installierbar. App unter Port 3000"
fi
fi
if [ "$WITH_PROXY" = "1" ] && command -v caddy >/dev/null 2>&1; then
PROXY_OK=1
APP_PORT="$(env_value PORT)"; case "$APP_PORT" in ''|*[!0-9]*) APP_PORT=3000 ;; esac
# Write only the first time – own additions (more pages) stay at updates
if ! grep -q "layerholm-proxy" "$CADDYFILE" 2>/dev/null; then
  [ -f "$CADDYFILE" ] && cp "$CADDYFILE" "$CADDYFILE.orig"
  cat > "$CADDYFILE" <<EOF
# layerholm-proxy – after a change: systemctl reload caddy
# More sites: add your own block with name and port, e.g.
#   http://drucker.home {
#     reverse_proxy 127.0.0.1:3001
#   }

http://layerholm.home, http://layerholm.fritz.box, http://layerholm {
	reverse_proxy 127.0.0.1:${APP_PORT:-3000}
}

# Everything else on port 80 (e.g. a call by IP) also ends up in Layerholm
:80 {
	reverse_proxy 127.0.0.1:${APP_PORT:-3000}
}
EOF
fi
caddy_port_follow "$APP_PORT"
systemctl enable caddy >/dev/null 2>&1 || true
systemctl restart caddy || { PROXY_OK=0; echo "    Achtung: Caddy startet nicht (Port 80 belegt?): journalctl -u caddy -n 30"; }
fi
sleep 2

PORT="$(grep -E '^PORT=' "$ENV_FILE" | cut -d= -f2 || true)"   # if the line is missing, set -euo pipefail would abort here otherwise
IP="$(hostname -I | awk '{print $1}')"
# Only name the version if there is a version file; otherwise two spaces would stand in the message
VERSION_TEXT="$(cat "$APP_DIR/VERSION" 2>/dev/null || true)"; VERSION_TEXT="${VERSION_TEXT:+ $VERSION_TEXT}"
if systemctl is-active --quiet "$NAME"; then
  echo
  if [ "$PROXY_OK" = "1" ]; then
    echo "Fertig! Layerholm${VERSION_TEXT} läuft unter:  http://$(hostname).local"
    echo "                         sonst:  http://$IP  oder  http://$IP:${PORT:-3000}"
  else
    echo "Fertig! Layerholm${VERSION_TEXT} läuft unter:  http://$(hostname).local:${PORT:-3000}"
    echo "                         sonst:  http://$IP:${PORT:-3000}"
    echo "Ohne Portnummer: eigenen Reverse-Proxy davor setzen oder install.sh mit WITH_PROXY=1 erneut ausführen."
  fi
  echo "Daten liegen in: $DATA_DIR"
  if [ -f "$GATEWAY_ENV_FILE" ] || [ -f "${GATEWAY_ENV_FILE%/*}/$GW_ENV_OLD" ]; then
    if gateway_on "$(gateway_value GATEWAY_ENABLED)"; then GATEWAY_STATE=an; else GATEWAY_STATE="aus (GATEWAY_ENABLED=1 in $GATEWAY_ENV_FILE einschalten)"; fi
    GUEST_PORT="$(gateway_value GATEWAY_PORT)"; case "$GUEST_PORT" in ''|*[!0-9]*) GUEST_PORT=3100 ;; esac
    echo "Gast-Zugang: $GATEWAY_STATE; Ports $GUEST_PORT (Gäste) und $(port_check "$(gateway_value GATEWAY_SYNC_PORT)") (nur 127.0.0.1) nie im Router freigeben"
    if [ -n "$(gateway_value GATEWAY_CLAMD)" ]; then
      echo "Sofortscan des Gast-Zugangs: an (clamd eingetragen). Ab Werk lehnt er dann ab, was clamd nicht prüfen kann (GATEWAY_CLAMD_STRICT)."
    else
      echo "Sofortscan des Gast-Zugangs: aus (kein clamd). Dateien von Gästen prüft dann nur die App. clamd nachrüsten:  WITH_CLAMD=1 bash layerholm/install.sh"
    fi
    [ "$GATEWAY_ROLLED_BACK" = 1 ] && echo "ACHTUNG: Der neue Gast-Zugang lief nicht, es läuft der vorige (siehe Meldung oben)."
  fi
  if [ -n "$(ls -A "$PREVIOUS_DIR" 2>/dev/null)" ]; then
    echo "Macht die neue Fassung später Probleme:  bash layerholm/install.sh --rollback  (holt die vorige Fassung zurück)"
  fi
  if [ -n "$SMB_PW" ]; then
    echo
    echo "Freigabe für Druckdateien:  \\\\$IP\\druckdateien"
    echo "   Benutzer: druck"
  # Do not print the password: the output often ends up in a log (update scripts redirect it to a file)
    echo "   Passwort anzeigen:  grep SMB_PASSWORD $ENV_FILE"
  fi
  # setup code (check order s12d3-3): the app creates it at start as long as there is no account; the browser asks for it as the first step
  # the folder belongs to the app: only a plain file is read (a link would print a file of root, a pipe would wait for ever)
  if [ -f "$DATA_DIR/setup-code.txt" ] && [ ! -L "$DATA_DIR/setup-code.txt" ] && [ -s "$DATA_DIR/setup-code.txt" ]; then
    echo
    echo "Einrichtungscode für das erste Konto:  $(head -n 1 "$DATA_DIR/setup-code.txt")"
    if [ "$PROXY_OK" = "1" ]; then echo "   Adresse:  http://$(hostname).local  oder  http://$IP"; else echo "   Adresse:  http://$IP:${PORT:-3000}"; fi
    echo "   Der Browser fragt ihn beim ersten Öffnen. Später nachlesen:  cat $DATA_DIR/setup-code.txt"
  fi
else
  echo "Der Dienst ist nicht gestartet. Fehler ansehen mit:  journalctl -u $NAME -n 50"
  exit 1
fi
