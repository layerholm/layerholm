#!/bin/sh
# Start in the container: give the data folder to the app user (mounted NAS folders are often owned by root), then continue without root.
# PUID/PGID (as usual on Unraid/Synology) set the user and group number of the files that are created.
set -e
PUID="${PUID:-1000}"
PGID="${PGID:-1000}"

# ---- Old names of the environment variables (R32 stage 2) ----
# The table old -> new is shared/legacy-env.tsv (one file for app, gateway and scripts). Rule as in shared/legacy-env.js: if the new name is
# set (even empty), it wins and the old one is ignored. Otherwise the value of the old name is used under the new name. The old name leaves the
# environment, and a line in the log says which name to use.
legacy_env() {
  local tsv="" f tab old new scope old_value new_set
  for f in "${LEGACY_ENV_FILE:-}" "$(dirname "$0")/shared/legacy-env.tsv" /app/shared/legacy-env.tsv; do
    [ -n "$f" ] && [ -f "$f" ] && { tsv="$f"; break; }
  done
  [ -n "$tsv" ] || return 0
  tab="$(printf '\t')"
  while IFS="$tab" read -r old new scope || [ -n "$old" ]; do
    case "$old" in ''|\#*) continue ;; esac
    case "$old$new" in *[!A-Z0-9_]*) continue ;; esac
    eval "old_value=\"\${$old:-}\"; new_set=\"\${$new+x}\""
    [ -n "$old_value" ] || continue
    if [ -z "$new_set" ]; then
      export "$new=$old_value"
      echo "Hinweis: Umgebungsvariable $old ist veraltet, bitte $new verwenden (der alte Name gilt vorerst weiter)."
    else
      echo "Hinweis: Umgebungsvariable $old ist veraltet und wird ignoriert, weil $new gesetzt ist."
    fi
    unset "$old"
  done < "$tsv"
}
legacy_env
# ---- Old names of folders, options and values (table legacy/aliases-p1.tsv: kind <TAB> old <TAB> new) ----
LEGACY_TABLE=""
for f in "${LEGACY_ALIAS_FILE:-}" "$(dirname "$0")/legacy/aliases-p1.tsv" /app/legacy/aliases-p1.tsv; do
  [ -n "$f" ] && [ -f "$f" ] && { LEGACY_TABLE="$f"; break; }
done
# legacy_old <kind> <new name>: the old name of a name from the table (empty when there is none)
legacy_old() {
  local kind old new
  [ -n "$LEGACY_TABLE" ] || return 0
  while IFS="$(printf '\t')" read -r kind old new _ || [ -n "$kind" ]; do
    if [ "$kind" = "$1" ] && [ "$new" = "$2" ]; then echo "$old"; return 0; fi
  done < "$LEGACY_TABLE"
  return 0
}
# legacy_new <kind> <old name>: the new name of an old one (the name itself when it is not in the table)
legacy_new() {
  local kind old new
  [ -n "$LEGACY_TABLE" ] || { echo "$2"; return 0; }
  while IFS="$(printf '\t')" read -r kind old new _ || [ -n "$kind" ]; do
    if [ "$kind" = "$1" ] && [ "$old" = "$2" ]; then echo "$new"; return 0; fi
  done < "$LEGACY_TABLE"
  echo "$2"
}
# ha_options_migrate: Home Assistant add-on only (SUPERVISOR_TOKEN is set). A removed option keeps its stored value in the Supervisor, but options.json no
# longer holds it. This reads the stored old values through the add-on API, stores the options under the new names and sets HA_MIGRATED to the names
# of the options that are on because of an old value (lib/ha/options-migration.js). A failure never stops the start.
HA_MIGRATED=""
ha_options_migrate() {
  [ -n "${SUPERVISOR_TOKEN:-}" ] && [ -n "$LEGACY_TABLE" ] || return 0
  HA_MIGRATED="$(node "${HA_OPTIONS_MIGRATION:-/app/lib/ha/options-migration.js}" "$LEGACY_TABLE")" || HA_MIGRATED=""
}
# option_true <option>: is the option (or its old name from the table) true in the add-on options?
option_true() {
  case " $HA_MIGRATED " in *" $1 "*) return 0 ;; esac
  local keys="$1 $(legacy_old ha-option "$1")"
  [ "$(KEYS="$keys" node -p "try{const o=JSON.parse(require('fs').readFileSync('$OPTIONS_JSON','utf8'));process.env.KEYS.split(' ').some((k)=>k&&o[k]===true)?1:0}catch(e){0}" 2>/dev/null)" = 1 ]
}
# ---- End old names ----

# ---- Guest gateway (M5): second process in the same container, own user "gateway" (same number 10100 as its old name), own folder /data/gateway (mode 700; an old folder is renamed) ----
# Off, everything stays as before. On: GATEWAY_ENABLED=1 (Home Assistant add-on: option "guest_gateway"; the old option name from the table still counts). GATEWAY_ONLY=1 starts only the gateway
# (second container, see docker-compose.yml). The gateway runs under node --permission and sees only its own folder.
DATA_DIR="${DATA_DIR:-/data}"
# This tells the gateway that it runs in a container (D4): guests count as "outside" there by default (GATEWAY_INNER_NETWORKS excludes networks). Under node --permission
# it cannot read /.dockerenv itself. The images set it in the ENV line as well; 0 switches it off.
export GATEWAY_DOCKER="${GATEWAY_DOCKER:-1}"
GATEWAY_PROG="${GATEWAY_PROG:-/app/gateway}"
OPTIONS_JSON="${OPTIONS_JSON:-/data/options.json}"
# gateway_dir_default: data folder of the gateway inside the data folder. Its name is gateway; an old folder (name from the table) is renamed when gateway is missing.
# If that fails (e.g. a mounted folder), the old name stays in use. If both exist, gateway wins; the old folder is not touched.
gateway_dir_default() {
  local old; old="$(legacy_old dir gateway)"
  [ -n "$old" ] || { echo "$DATA_DIR/gateway"; return 0; }
  if [ ! -e "$DATA_DIR/gateway" ] && [ ! -L "$DATA_DIR/gateway" ] && [ -d "$DATA_DIR/$old" ] && [ ! -L "$DATA_DIR/$old" ]; then
    if mv "$DATA_DIR/$old" "$DATA_DIR/gateway" 2>/dev/null; then
      echo "Datenordner des Gast-Zugangs umbenannt: $old -> gateway" >&2
    else
      echo "Hinweis: Der Ordner $DATA_DIR/$old lässt sich nicht in gateway umbenennen (eingehängt?). Er bleibt in Gebrauch; hänge ihn künftig als $DATA_DIR/gateway ein." >&2
      echo "$DATA_DIR/$old"; return 0
    fi
  elif [ -d "$DATA_DIR/$old" ] && [ -d "$DATA_DIR/gateway" ]; then
    echo "WARNUNG: $DATA_DIR/$old und $DATA_DIR/gateway liegen beide da. Es gilt gateway; pforte bleibt unberührt stehen und wird nicht gemischt." >&2
  fi
  echo "$DATA_DIR/gateway"
}
GATEWAY_DIR="${GATEWAY_DATA_DIR:-$(gateway_dir_default)}"
ha_options_migrate
if [ -z "${GATEWAY_ENABLED:-}" ] && { [ -f "$OPTIONS_JSON" ] || [ -n "$HA_MIGRATED" ]; }; then
  option_true guest_gateway && GATEWAY_ENABLED=1
fi
[ "${GATEWAY_ONLY:-}" = 1 ] && GATEWAY_ENABLED=1
# Print inbox only for the app (D7, a11c-3): environment PRINTFILES_PRIVATE=1 or, in the Home Assistant add-on, the option printfiles_private (off by default).
# Off, the print inbox stays 777 (Samba and the HA share write there as a foreign user).
if [ -z "${PRINTFILES_PRIVATE:-}" ] && { [ -f "$OPTIONS_JSON" ] || [ -n "$HA_MIGRATED" ]; }; then
  option_true printfiles_private && PRINTFILES_PRIVATE=1
fi
# Export it: the app reads the same switch (lib/printing/queue.js) and would otherwise set the folder back to 777 at start.
[ -n "${PRINTFILES_PRIVATE:-}" ] && export PRINTFILES_PRIVATE
case "$(legacy_new value "${GATEWAY_ENABLED:-}")" in 1|true|yes) GATEWAY_ENABLED=1 ;; *) GATEWAY_ENABLED=0 ;; esac
[ -f "$GATEWAY_PROG/server.js" ] || GATEWAY_ENABLED=0

# ---- HTTPS proxy of the Home Assistant add-on (option guest_proxy) ----
# guest_proxy_list: the addresses of the option, comma separated (nothing when empty or missing); status 1 = unusable value. Only single addresses:
# the gateway trusts the headers of a registered proxy, so a network would let a guest in it forge them. 172.30.32.1 is refused for the same
# reason: it is the gateway of the add-on network, and connections of many clients can arrive from it.
guest_proxy_list() {
  node -e '
    let raw = "";
    try { raw = String(JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")).guest_proxy || "").trim(); } catch (e) { process.exit(0); }
    const list = raw.split(/[,;\s]+/).filter(Boolean);
    const bad = list.length > 16 || list.some((a) => !require("net").isIP(a) || a.replace(/^::ffff:/i, "") === "172.30.32.1");
    if (bad || (raw && !list.length)) process.exit(1);
    process.stdout.write(list.join(","));
  ' "$OPTIONS_JSON"
}
# guest_proxy_setup: set what the guide sets for a gateway behind a proxy. Empty option, or values already in the environment: nothing changes.
guest_proxy_setup() {
  local list
  [ -f "$OPTIONS_JSON" ] && [ -z "${GATEWAY_PROXY:-}${GATEWAY_PROXY_ADDRESSES:-}" ] || return 0
  if ! list="$(guest_proxy_list)"; then
    echo "Warnung: Die Option guest_proxy ist ungültig. Erlaubt sind einzelne IP-Adressen (durch Komma getrennt), keine Namen und Netze und nicht 172.30.32.1. Der Gast-Zugang startet ohne eingetragenen Proxy."
    return 0
  fi
  [ -n "$list" ] || return 0
  export GATEWAY_PROXY=1 GATEWAY_PROXY_ADDRESSES="$list" GATEWAY_COOKIE_SECURE="${GATEWAY_COOKIE_SECURE:-1}"
  echo "Gast-Zugang: HTTPS-Proxy eingetragen: $list"
}
if [ "$GATEWAY_ENABLED" = 1 ]; then guest_proxy_setup; fi
# ---- End HTTPS proxy ----

# gateway_prepare: create the folder, give it only to the gateway (700), create the key if it is missing
gateway_prepare() {
  # before mkdir: the folder lies in the data folder, which belongs to the app, and root must not follow a link from there
  if [ -L "$GATEWAY_DIR" ]; then echo "Warnung: $GATEWAY_DIR ist ein Link. Der Gast-Zugang startet nicht"; return 1; fi
  mkdir -p "$GATEWAY_DIR"
  chown -h gateway:gateway "$GATEWAY_DIR" 2>/dev/null || true
  chmod 700 "$GATEWAY_DIR" 2>/dev/null || true
  find "$GATEWAY_DIR" -maxdepth 2 ! -user gateway -exec chown -h gateway:gateway {} + 2>/dev/null || true
  if [ -L "$GATEWAY_DIR/sync-key.json" ]; then echo "Warnung: sync-key.json ist ein Link. Der Gast-Zugang startet nicht"; return 1; fi
  if [ -L "$GATEWAY_DIR/sync-schluessel.json" ]; then echo "Warnung: sync-schluessel.json ist ein Link. Der Gast-Zugang startet nicht"; return 1; fi
  # Always run: --create-key first renames old files (old database, key file, separation file and files folder; R32 E1b) and creates the key only if it is missing. An existing key makes the command end with an error (key file exists already): that is the normal case at every start and does not belong in the log (stderr off). If the key is missing afterwards, the check below reports it.
  su-exec gateway env GATEWAY_DATA_DIR="$GATEWAY_DIR" node "$GATEWAY_PROG/server.js" --create-key >/dev/null 2>&1 || true
  # Without a key (e.g. NFS with root_squash) only the gateway does not start; the app keeps running
  [ -f "$GATEWAY_DIR/sync-key.json" ] || { echo "Warnung: Schlüssel des Gast-Zugangs nicht anlegbar ($GATEWAY_DIR beschreibbar für den Benutzer gateway?). Der Gast-Zugang startet nicht"; return 1; }
}

# gateway_app_side: close the data folder for others, provide key and address for the app (only with the app in the same container)
gateway_app_side() {
  chmod 751 "$DATA_DIR" 2>/dev/null || true
  find "$DATA_DIR" -mindepth 1 -maxdepth 1 ! -type l ! -name "$(basename "$GATEWAY_DIR")" ! -path "$PRINTFILES_DIR" -exec chmod o-rwx {} + 2>/dev/null || true
  # the data folder belongs to the app: whatever it put at the key copy (a link, also one to a folder, a folder, a pipe) is removed, never followed
  if [ -L "$DATA_DIR/gateway-key.json" ] || { [ -e "$DATA_DIR/gateway-key.json" ] && [ ! -f "$DATA_DIR/gateway-key.json" ]; }; then
    rm -rf -- "$DATA_DIR/gateway-key.json"
  fi
  [ -f "$GATEWAY_DIR/sync-key.json" ] && [ ! -L "$GATEWAY_DIR/sync-key.json" ] && install -m 600 -o layerholm -g "$APP_GROUP" "$GATEWAY_DIR/sync-key.json" "$DATA_DIR/gateway-key.json" || echo "Warnung: Schlüssel des Gast-Zugangs fehlt oder ist ein Link. Keine Kopie für die App"
  export GATEWAY_URL="${GATEWAY_URL:-http://127.0.0.1:${GATEWAY_SYNC_PORT:-3101}}"
  export GATEWAY_KEY_FILE="${GATEWAY_KEY_FILE:-$DATA_DIR/gateway-key.json}"
  export GATEWAY_APP_DATA="${GATEWAY_APP_DATA:-$DATA_DIR}"
}

# gateway_process: the gateway in the foreground, without the secrets of the app in the environment, with the permission system of Node
gateway_process() {
  exec su-exec gateway env -u APP_PASSWORD -u SUPERVISOR_TOKEN -u HASSIO_TOKEN -u GATEWAY_KEY_FILE -u GATEWAY_URL \
    GATEWAY_ENABLED=1 GATEWAY_DATA_DIR="$GATEWAY_DIR" GATEWAY_HOST="${GATEWAY_HOST:-0.0.0.0}" HOME="$GATEWAY_DIR" \
    node --disable-warning=ExperimentalWarning --permission --allow-fs-read="$GATEWAY_PROG" --allow-fs-read="$GATEWAY_DIR" \
    --allow-fs-write="$GATEWAY_DIR" "$GATEWAY_PROG/server.js"
}

# gateway_selftest: can the gateway read the app data? Then warn (the app shows the state as well)
gateway_selftest() {
  su-exec gateway env GATEWAY_DATA_DIR="$GATEWAY_DIR" GATEWAY_APP_DATA="${GATEWAY_APP_DATA:-$([ "${GATEWAY_ONLY:-}" = 1 ] || echo "$DATA_DIR")}" \
    node --disable-warning=ExperimentalWarning "$GATEWAY_PROG/server.js" --check-separation || echo "Warnung: Der Gast-Zugang kann App-Daten lesen. Rechte im Datenordner prüfen."
}

# gateway_printfiles_warning: the self test of the gateway checks only the data folder. Here the print files: if the gateway user can write there, a warning goes to the log.
gateway_printfiles_warning() {
  local d
  for d in "$PRINTFILES_DIR/Warteschlange" "$PRINTFILES_DIR/Drucke"; do
    if su-exec gateway test -w "$d" 2>/dev/null; then
      echo "Warnung: Der Benutzer gateway kann in $d schreiben (Modus 777). Sperren mit PRINTFILES_PRIVATE=1 (Home-Assistant-Add-on: Option printfiles_private), wenn nur die App dort schreiben muss."
      return 0
    fi
  done
}

# gateway_loop: restart the gateway when it ends (after 5 seconds); SIGTERM ends it and the loop
gateway_loop() {
  CH=""
  trap 'kill -TERM "$CH" 2>/dev/null; exit 0' TERM INT
  while :; do
    gateway_process & CH=$!
    wait "$CH" || true
    sleep 5
  done
}

# gateway_only: only the gateway (second container). Runs until the container is stopped.
gateway_only() {
  id gateway >/dev/null 2>&1 || { echo "Benutzer gateway fehlt im Abbild"; exit 1; }
  gateway_prepare
  gateway_selftest || true
  exec su-exec gateway env -u APP_PASSWORD GATEWAY_ENABLED=1 GATEWAY_DATA_DIR="$GATEWAY_DIR" GATEWAY_HOST="${GATEWAY_HOST:-0.0.0.0}" HOME="$GATEWAY_DIR" \
    node --disable-warning=ExperimentalWarning --permission --allow-fs-read="$GATEWAY_PROG" --allow-fs-read="$GATEWAY_DIR" \
    --allow-fs-write="$GATEWAY_DIR" "$GATEWAY_PROG/server.js"
}

# app_with_gateway: app and gateway side by side; the shell passes SIGTERM on to the app and then ends the gateway
app_with_gateway() {
  gateway_prepare || { echo "Der Gast-Zugang startet nicht; die App läuft ohne ihn."; exec su-exec layerholm "$@"; }
  gateway_app_side
  gateway_selftest || true
  gateway_printfiles_warning
  gateway_loop & LOOP_PID=$!
  trap 'kill -TERM "$APP" 2>/dev/null' TERM INT
  ( umask 027; exec su-exec layerholm "$@" ) & APP=$!
  RC=0
  wait "$APP" || RC=$?
  while kill -0 "$APP" 2>/dev/null; do wait "$APP" || RC=$?; done
  kill -TERM "$LOOP_PID" 2>/dev/null || true
  wait "$LOOP_PID" 2>/dev/null || true
  exit "$RC"
}
# ---- End guest gateway ----
# ---- Move data folders ----
# Rename old folder names (print files, library, ...) first, then create folders: if the entrypoint created printfiles with its
# subfolders before, the app took the old folder for both being there and did not take it over. The rule lives only in
# lib/core/data-names.js (the app start uses the same); here the entrypoint calls it as root before it creates anything.
data_dir_move() {
  local cli="" f
  for f in "$(dirname "$0")/lib/core/data-names-cli.js" /app/lib/core/data-names-cli.js; do
    [ -f "$f" ] && { cli="$f"; break; }
  done
  [ -n "$cli" ] && [ -d "$DATA_DIR" ] && node "$cli" "$DATA_DIR" || true
  # An old value PRINTFILES_DIR=.../<old folder> points to the new name after the move
  OLD_PRINT_DIR="$(legacy_old dir printfiles)"
  if [ -n "$OLD_PRINT_DIR" ] && [ "${PRINTFILES_DIR:-}" = "$DATA_DIR/$OLD_PRINT_DIR" ] && [ ! -e "$DATA_DIR/$OLD_PRINT_DIR" ]; then
    PRINTFILES_DIR="$DATA_DIR/printfiles"; export PRINTFILES_DIR
  fi
}
# ---- End move data folders ----
# printfiles_no_link: stop if PRINTFILES_DIR, or a folder between it and the data folder or the root, is a symbolic link. Root creates
# folders and hands them over below it: a link put there by the app or another add-on would let root act on any folder. One link is
# our own: data-names.js links the new name to a mounted folder with the old name.
printfiles_no_link() {
  local p="${PRINTFILES_DIR%/}"
  while [ -n "$p" ] && [ "$p" != / ] && [ "$p" != . ] && [ "$p" != "${DATA_DIR%/}" ]; do
    if [ -L "$p" ] && { [ -z "${OLD_PRINT_DIR:-}" ] || [ "$(readlink "$p")" != "${DATA_DIR%/}/$OLD_PRINT_DIR" ]; }; then
      echo "Fehler: $p ist eine Verknüpfung (Link). Aus Sicherheitsgründen startet Layerholm so nicht. Ersetze den Link durch einen echten Ordner oder stelle PRINTFILES_DIR auf den Ordner selbst ein." >&2
      return 1
    fi
    p="$(dirname "$p")"
  done
  return 0
}
if [ "$(id -u)" = "0" ]; then
  [ "${GATEWAY_ONLY:-}" = 1 ] && gateway_only
  if [ "$(id -u layerholm 2>/dev/null)" != "$PUID" ] || [ "$(id -g layerholm 2>/dev/null)" != "$PGID" ]; then
    deluser layerholm 2>/dev/null || true
    delgroup layerholm 2>/dev/null || true
    # If the group number exists already (e.g. PGID=100 = users on Alpine), take that group instead of silently using another one
    GRP="$(awk -F: -v g="$PGID" '$3 == g { print $1; exit }' /etc/group)"
    if [ -z "$GRP" ]; then
      addgroup -g "$PGID" -S layerholm 2>/dev/null || { echo "Warnung: Gruppe $PGID nicht anlegbar, Layerholm nimmt eine andere"; addgroup -S layerholm; }
      GRP=layerholm
    fi
    adduser -u "$PUID" -S -G "$GRP" -h /data layerholm 2>/dev/null || { echo "Warnung: Benutzer $PUID nicht anlegbar, Layerholm nimmt einen anderen"; adduser -S -G "$GRP" -h /data layerholm; }
  fi
  data_dir_move
  printfiles_no_link || exit 1
  mkdir -p "$DATA_DIR" "$PRINTFILES_DIR" "$DATA_DIR/backups"
  # Group of the app user – with PGID=100 (Synology) it is called users, not layerholm. With the wrong
  # name chown failed silently, and e.g. the backups folder stayed root → the nightly backup did not work.
  APP_GROUP="$(id -gn layerholm)"
  # chown -h: change symbolic links themselves, not their target – otherwise the app user could, with a link in the
  # data folder (e.g. to /etc/shadow), make root hand foreign files to them at the next start.
  # only change what does not match yet. Walk the whole tree only when PUID/PGID changed (marker in the
  # data folder) – otherwise only the top two levels: big libraries on the NAS would delay every start
  # (external check 29.11., EXT-6).
  OWNER_MARK="$DATA_DIR/.layerholm-owner"
  # The marker of earlier versions (table legacy/aliases-p1.tsv, kind "file") is taken over, so the next start stays short. It wins over a
  # marker of this version: it only exists when an earlier version ran last (way back), perhaps with another PUID
  OWNER_BEFORE="$(awk -F '\t' '$1 == "file" && $3 == ".layerholm-owner" { print $2; exit }' /app/legacy/aliases-p1.tsv 2>/dev/null | tr -d '\r')"
  if [ -n "$OWNER_BEFORE" ] && [ -f "$DATA_DIR/$OWNER_BEFORE" ] && [ ! -L "$DATA_DIR/$OWNER_BEFORE" ]; then mv -f "$DATA_DIR/$OWNER_BEFORE" "$OWNER_MARK" 2>/dev/null || true; fi
  OWNER="$(id -u layerholm):$(id -g layerholm)"
  DEPTH=""
  [ -f "$OWNER_MARK" ] && [ ! -L "$OWNER_MARK" ] && [ "$(cat "$OWNER_MARK" 2>/dev/null)" = "$OWNER" ] && DEPTH="-maxdepth 2"
  # shellcheck disable=SC2086 # DEPTH is empty or two words on purpose
  find "$DATA_DIR" $DEPTH -path "$GATEWAY_DIR" -prune -o \( ! -user layerholm -o ! -group "$APP_GROUP" \) -exec chown -h "layerholm:$APP_GROUP" {} + 2>/dev/null || true
  # a pipe or folder the app put there is left alone: writing into a pipe would hang the start
  [ -L "$OWNER_MARK" ] || { [ -e "$OWNER_MARK" ] && [ ! -f "$OWNER_MARK" ]; } || { echo "$OWNER" > "$OWNER_MARK" && chown -h "layerholm:$APP_GROUP" "$OWNER_MARK"; } 2>/dev/null || true
  # The print files folder (e.g. under /share in the Home Assistant add-on) is often owned by root: give the folder itself and the
  # inbox folders to the app user, writable for all (Samba writes there as another user).
  # Not recursive – many foreign files can be in there.
  mkdir -p "$PRINTFILES_DIR/Drucke" "$PRINTFILES_DIR/Warteschlange" "$PRINTFILES_DIR/Bibliothek"
  chown -h "layerholm:$APP_GROUP" "$PRINTFILES_DIR" "$PRINTFILES_DIR/Drucke" "$PRINTFILES_DIR/Warteschlange" "$PRINTFILES_DIR/Bibliothek" 2>/dev/null || true
  # chmod has no -h and follows links → skip links (same reason as above)
  # At 777 every other user in the container can write there, also the gateway user.
  # PRINTFILES_PRIVATE=1 locks all print folders with or without gateway (770, only the app user and its group); then Samba/the HA share
  # write only with this group.
  MODE_PRINT=777; [ "${PRINTFILES_PRIVATE:-0}" = 1 ] && MODE_PRINT=770
  for d in "$PRINTFILES_DIR/Drucke" "$PRINTFILES_DIR/Warteschlange" "$PRINTFILES_DIR/Bibliothek"; do
    [ -L "$d" ] || chmod "$MODE_PRINT" "$d" 2>/dev/null || true
  done
  [ -L "$PRINTFILES_DIR" ] || chmod "$([ "$MODE_PRINT" = 770 ] && echo 770 || echo 775)" "$PRINTFILES_DIR" 2>/dev/null || true
  [ "$GATEWAY_ENABLED" = 1 ] && app_with_gateway "$@"
  exec su-exec layerholm "$@"
fi
exec "$@"
