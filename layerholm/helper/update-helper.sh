#!/usr/bin/env bash
# Layerholm update helper: installs a signed release as root when the app asks for it.
# install.sh puts this file to /usr/local/lib/layerholm/ (root only) and WITHOUT the block "test hooks" below. It is started by
# layerholm-update.path when the app writes the request file. The app is NOT trusted: it hands over one release name and nothing else.
#   update-helper.sh          handle a pending request
#   update-helper.sh ready    ask the app whether it may be stopped now (install.sh calls this; 0 = yes, 3 = no)
# Every failure code of fail() needs a German text in lib/core/update-helper.js (tests/unit/update-helper-codes).
set -euo pipefail
export LC_ALL=C
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
umask 022

# The only source of releases. Not from the environment, the data folder or the app settings.
REPO=https://github.com/layerholm/layerholm
API=https://api.github.com/repos/layerholm/layerholm
PROTOCOLS='=https'
PREFIX=""
APP_USER=layerholm
APP_GROUP=layerholm
NAMESPACE=layerholm-release
MANIFEST_MAX=512
SIGNATURE_MAX=4096
JSON_MAX=524288
PACKAGE_MAX=$((200 * 1024 * 1024))
UNPACKED_MAX=$((500 * 1024 * 1024))
REQUEST_MAX=64
REQUEST_AGE_MAX=600
LOG_LINES_MAX=4000
# free space needed before anything is changed (KB)
SPARE_STATE_KB=$((300 * 1024))
SPARE_APP_KB=$((300 * 1024))
SPARE_DATA_KB=$((100 * 1024))
SELF="$(readlink -f "$0" 2>/dev/null || echo "$0")"

# as_app <command>: run it with the rights of the app user (everything that touches the data folder, which belongs to the app)
as_app() { setpriv --reuid="$APP_USER" --regid="$APP_GROUP" --clear-groups -- "$@"; }
# take_lock: only one run at a time (the lock is closed for install.sh, so that nothing it starts keeps it)
take_lock() { exec 9>"$STATE/lock"; flock -n 9; }
# free_kb <folder>: free space on its file system
free_kb() { df -Pk "$1" | awk 'NR==2 {print $4}'; }
INSTALL_ENV=()

# >>> test hooks
# Only in the source tree: install.sh deletes this block, so nothing in the environment can redirect an installed helper.
if [ -n "${LAYERHOLM_HELPER_TEST:-}" ]; then
  # shellcheck source=/dev/null
  . "$LAYERHOLM_HELPER_TEST"
fi
# <<< test hooks

APP_DIR="$PREFIX/opt/layerholm"
ENV_FILE="$PREFIX/etc/default/layerholm"
LIB="$PREFIX/usr/local/lib/layerholm"
SIGNERS="$LIB/release-signers"
OPTIONS="$LIB/install-options"
STATE="$PREFIX/var/lib/layerholm-update"
LOG="$PREFIX/var/log/layerholm-update.log"

log() { printf '%s %s\n' "$(date '+%F %T')" "$*" >> "$LOG" 2>/dev/null || true; }

# option <NAME>: value written by install.sh (only letters, digits and / . _ - ; never executed)
option() {
  local v=""
  v="$(sed -nE "s/^$1=([A-Za-z0-9_./-]*)\$/\\1/p" "$OPTIONS" 2>/dev/null | tail -n 1 || true)"
  printf '%s' "$v"
}
DATA_DIR="$(option DATA_DIR)"
[ -n "$DATA_DIR" ] || DATA_DIR="/var/lib/layerholm"
DATA_DIR="$PREFIX$DATA_DIR"
REQUEST="$DATA_DIR/update-request"
TAKEN="$REQUEST.taken"

# ---------- Status for the app (root-owned, readable) ----------
TAG=""; FROM=""; TO=""; STARTED="$(date +%s)"; STEP=check; ROLLED_BACK=false
# safe <text>: only characters of version texts
safe() { printf '%s' "$1" | tr -cd 'A-Za-z0-9.() -' | cut -c1-60; }
# status <state> <code>
status() {
  local finished=0 tmp
  [ "$1" = running ] || finished="$(date +%s)"
  tmp="$STATE/status.json.new"
  printf '{"state":"%s","step":"%s","code":"%s","tag":"%s","from":"%s","to":"%s","started":%d,"finished":%d,"rolled_back":%s}\n' \
    "$1" "$STEP" "$2" "$(safe "$TAG")" "$(safe "$FROM")" "$(safe "$TO")" "$STARTED" "$finished" "$ROLLED_BACK" > "$tmp"
  chmod 644 "$tmp"
  mv -f "$tmp" "$STATE/status.json"
}
step() { STEP="$1"; status running ""; log "Schritt: $1"; }
DONE=0
# fail <code> <log text>: record the reason and stop. The text never contains anything from a rejected request.
fail() {
  DONE=1
  status failed "$1"
  log "ABBRUCH ($1): $2"
  exit 1
}
# interrupted: stopped from outside. bash runs this only after install.sh has ended, and that puts the previous version back first: say so.
interrupted() {
  if [ "$STEP" = install ] && [ "$(installed_version)" = "$FROM" ]; then ROLLED_BACK=true; fi
  fail interrupted "Der Lauf wurde beendet"
}
# request_drop: remove the request files with the rights of the app (a folder or link there goes too)
request_drop() { as_app rm -rf -- "$REQUEST" "$TAKEN" 2>/dev/null || true; }

# ---------- Ask the app before it is stopped ----------
# env_value <NAME>: value from the settings file of the app (as systemd reads it)
env_value() {
  local w
  w="$(grep -E "^[[:space:]]*$1=" "$ENV_FILE" 2>/dev/null | tail -n 1 | cut -d= -f2- || true)"
  w="${w%$'\r'}"; w="${w#\"}"; w="${w%\"}"; w="${w#\'}"; w="${w%\'}"
  printf '%s' "$w" | tr -d '[:space:]'
}
# app_ready: 0 = the app says no print is running. 3 = a print runs or no readable answer.
app_ready() {
  local port host nonce answer
  port="$(env_value PORT)"; case "$port" in ''|*[!0-9]*) port=3000 ;; esac
  host="$(env_value HOST)"
  case "$host" in ''|0.0.0.0|::|'[::]') host=127.0.0.1 ;; \[*) ;; *:*) host="[$host]" ;; *[!A-Za-z0-9.-]*) host=127.0.0.1 ;; esac
  nonce="$(cat "$STATE/ask-nonce" 2>/dev/null || true)"
  answer="$(curl -q -g -fsS --max-time 10 -H "X-Layerholm-Nonce: $nonce" "http://$host:$port/health/update-ready" 2>/dev/null | head -c 100 || true)"
  case "$answer" in
    '{"printing":false}') return 0 ;;
    '{"printing":true}') echo printing > "$STATE/not-ready"; return 3 ;;
    *) echo no-answer > "$STATE/not-ready"; return 3 ;;
  esac
}

# ---------- The request ----------
# request_take: claim the request and set TAG. Returns 1 when there is none. The content is read once, never twice.
request_take() {
  local age content now mtime
  if [ ! -e "$REQUEST" ] && [ ! -L "$REQUEST" ]; then return 1; fi
  as_app rm -rf -- "$TAKEN" 2>/dev/null || true
  as_app mv -T -- "$REQUEST" "$TAKEN" 2>/dev/null || { request_drop; fail bad-request "Auftrag nicht zu übernehmen"; }
  if [ -L "$TAKEN" ] || [ ! -f "$TAKEN" ]; then request_drop; fail bad-request "Auftrag ist keine normale Datei"; fi
  if [ "$(stat -c %s -- "$TAKEN" 2>/dev/null || echo 999999)" -gt "$REQUEST_MAX" ]; then request_drop; fail bad-request "Auftrag ist zu groß"; fi
  mtime="$(stat -c %Y -- "$TAKEN" 2>/dev/null || echo 0)"; now="$(date +%s)"; age=$((now - mtime))
  # nofollow and nonblock: a link or a pipe put there in between is not followed and does not block
  content="$(as_app timeout 5 dd if="$TAKEN" iflag=nofollow,nonblock bs="$((REQUEST_MAX + 1))" count=1 2>/dev/null | tr -d '\0' || true)"
  request_drop
  if [ "$age" -gt "$REQUEST_AGE_MAX" ] || [ "$age" -lt -60 ]; then fail old-request "Auftrag ist zu alt ($age s)"; fi
  if [[ ! "$content" =~ ^v?[0-9]{4}\.[0-9]{1,2}\.[0-9]{1,2}(-[0-9]{1,3})?$ ]] && [[ ! "$content" =~ ^v?[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(-[0-9]{1,3})?$ ]]; then
    fail bad-request "Auftrag enthält keinen Release-Namen"
  fi
  TAG="$content"
  return 0
}

# ---------- Versions ----------
# version_parts <text>: "year month day number-of-the-day", as lib/core/update-release.js reads it
version_parts() {
  [[ "$1" =~ ([0-9]{4})[-.]([0-9]{1,2})[-.]([0-9]{1,2})(-([0-9]{1,3}))? ]] || return 1
  printf '%d %d %d %d\n' "$((10#${BASH_REMATCH[1]}))" "$((10#${BASH_REMATCH[2]}))" "$((10#${BASH_REMATCH[3]}))" "$((10#${BASH_REMATCH[5]:-1}))"
}
# is_newer <release> <installed>
is_newer() {
  local a b i x y
  a="$(version_parts "$1")" || return 1
  b="$(version_parts "$2")" || return 1
  read -r -a x <<< "$a"; read -r -a y <<< "$b"
  for i in 0 1 2 3; do
    [ "${x[i]}" -eq "${y[i]}" ] || { [ "${x[i]}" -gt "${y[i]}" ]; return; }
  done
  return 1
}
installed_version() { head -n 1 "$APP_DIR/VERSION" 2>/dev/null | tr -d '\r' || true; }

# ---------- Download and check ----------
# fetch <url> <file> <max bytes>
fetch() {
  curl -q -fsS -L --max-redirs 5 --proto "$PROTOCOLS" --proto-redir "$PROTOCOLS" --connect-timeout 20 --max-time 900 -A Layerholm-Update-Helper "$1" \
    | head -c "$(($3 + 1))" > "$2" || return 1
  [ "$(stat -c %s "$2")" -le "$3" ]
}
has_key() { grep -qE '^[^#[:space:]]' "$SIGNERS" 2>/dev/null; }
# release_public <json file>: the release exists under this name, no draft, no pre-release
release_public() {
  node -e 'const a = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    process.exit(a && a.tag_name === process.argv[2] && a.draft === false && a.prerelease === false ? 0 : 1);' "$1" "$TAG" 2>/dev/null
}
# manifest_read <file>: sets M_SHA and M_SIZE; the file must have exactly the four lines and name this release
manifest_read() {
  local lines
  mapfile -t lines < "$1"
  [ "${#lines[@]}" -eq 4 ] || return 1
  [ "${lines[0]}" = "layerholm-release 1" ] || return 1
  [ "${lines[1]}" = "release=$TAG" ] || return 1
  [[ "${lines[2]}" =~ ^sha256=([0-9a-f]{64})$ ]] || return 1
  M_SHA="${BASH_REMATCH[1]}"
  [[ "${lines[3]}" =~ ^size=([1-9][0-9]{0,9})$ ]] || return 1
  M_SIZE="${BASH_REMATCH[1]}"
  [ "$M_SIZE" -le "$PACKAGE_MAX" ]
}
# enough_space <folder> <KB>
enough_space() {
  local have
  have="$(free_kb "$1")"
  case "$have" in ''|*[!0-9]*) return 1 ;; esac
  [ "$have" -ge "$2" ]
}
# package_safe <file>: only files and folders below layerholm/, no "..", no links, not too large
package_safe() {
  local names types size
  names="$(tar --quoting-style=escape -tzf "$1")" || return 1
  [ -n "$names" ] || return 1
  # no "grep -q" behind a pipe: it stops at the first hit, a long list then ends the writer and pipefail turns the hit into "nothing found"
  [ -z "$(printf '%s\n' "$names" | grep -vE '^layerholm(/|$)')" ] || return 1
  [ -z "$(printf '%s\n' "$names" | grep -E '(^|/)\.\.(/|$)|\\')" ] || return 1
  types="$(tar -tvzf "$1" | cut -c1 | sort -u | tr -d '\n')" || return 1
  case "$types" in *[!d-]*) return 1 ;; esac
  size="$(tar --numeric-owner -tvzf "$1" | awk '{s += $3} END {printf "%.0f", s}')" || return 1
  [ "$size" -le "$UNPACKED_MAX" ]
}

# ---------- Install ----------
# install_switches: the choices of the last run of install.sh, as NAME=digits
install_switches() {
  local n v
  for n in NO_SAMBA SMB_FORCE NO_PROXY WITH_PROXY NO_CLAMAV NO_OCR NO_MDNS NO_GATEWAY WITH_GATEWAY WITH_CLAMD PROBE_SECONDS STABLE_SECONDS GATEWAY_PROBE_SECONDS; do
    v="$(option "$n")"
    case "$v" in ''|*[!0-9]*) continue ;; esac
    printf '%s=%s\n' "$n" "$v"
  done
}
# install_run: the install.sh of the checked package, with a clean environment. Its output goes to the log without codes and passwords.
install_run() {
  local switches=() line rc=0
  while IFS= read -r line; do switches+=("$line"); done < <(install_switches)
  ( cd "$STATE/package" && env -i PATH="$PATH" HOME=/root LANG=C.UTF-8 LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive \
      LAYERHOLM_BEFORE_STOP="$SELF" "${INSTALL_ENV[@]}" "${switches[@]}" bash layerholm/install.sh </dev/null 9>&- 2>&1 ) \
    | { grep --line-buffered -viE 'einrichtungscode|passwor|secret|token|schlüssel:' || true; } >> "$LOG" || rc=$?
  return "$rc"
}

log_trim() {
  [ -f "$LOG" ] || return 0
  if [ "$(wc -l < "$LOG")" -gt "$LOG_LINES_MAX" ]; then tail -n $((LOG_LINES_MAX / 2)) "$LOG" > "$LOG.new" && cat "$LOG.new" > "$LOG" && rm -f "$LOG.new"; fi
}

WORK=""
cleanup() {
  local rc=$?
  [ -z "$WORK" ] || rm -rf "$WORK"
  rm -f "$STATE/ask-nonce" "$STATE/not-ready"
  if [ "$rc" != 0 ] && [ "$DONE" != 1 ]; then status failed internal; log "ABBRUCH (internal): Fehler $rc im Schritt $STEP"; fi
}

run() {
  mkdir -p "$STATE" "$(dirname "$LOG")"
  chmod 755 "$STATE"
  touch "$LOG" && chmod 640 "$LOG"
  # a second run next to a first one only removes the request (otherwise the path unit would start it again and again)
  if ! take_lock; then request_drop; log "Ein Update läuft schon, dieser Auftrag wird verworfen"; return 0; fi
  log_trim
  trap cleanup EXIT
  # stopped from outside (systemctl stop, shutdown): say so, otherwise the status stays "running" (an untouched EXIT trap sees code 0)
  trap interrupted HUP INT TERM
  request_take || return 0
  log "Auftrag für $TAG"
  FROM="$(installed_version)"
  if ! is_newer "$TAG" "$FROM"; then
    # a second request for the release that has just been installed: keep the success in the status
    if [ "$(version_parts "$TAG")" = "$(version_parts "$FROM")" ] && grep -qF "\"state\":\"ok\"" "$STATE/status.json" 2>/dev/null; then
      log "$TAG ist schon installiert"; return 0
    fi
    fail not-newer "$TAG ist nicht neuer als $FROM"
  fi
  has_key || fail no-key "In $SIGNERS steht kein öffentlicher Schlüssel"
  step check
  WORK="$(mktemp -d "$STATE/work.XXXXXX")"
  chmod 700 "$WORK"
  fetch "$API/releases/tags/$TAG" "$WORK/release.json" "$JSON_MAX" || fail download "Angaben zum Release nicht abrufbar"
  release_public "$WORK/release.json" || fail not-public "$TAG ist kein veröffentlichtes Release"
  step download
  fetch "$REPO/releases/download/$TAG/layerholm-release.txt" "$WORK/manifest" "$MANIFEST_MAX" || fail download "layerholm-release.txt nicht geladen"
  fetch "$REPO/releases/download/$TAG/layerholm-release.txt.sig" "$WORK/manifest.sig" "$SIGNATURE_MAX" || fail download "Signatur nicht geladen"
  # the signature is checked over exactly the downloaded bytes, before anything in the file is read
  ssh-keygen -Y verify -f "$SIGNERS" -I "$NAMESPACE" -n "$NAMESPACE" -s "$WORK/manifest.sig" < "$WORK/manifest" >/dev/null 2>&1 \
    || fail signature "Die Signatur passt nicht zum Schlüssel im Helfer"
  manifest_read "$WORK/manifest" || fail manifest "layerholm-release.txt passt nicht zu $TAG"
  enough_space "$STATE" $((SPARE_STATE_KB + M_SIZE / 1024)) || fail disk "Zu wenig Platz in $STATE"
  enough_space "$(dirname "$APP_DIR")" "$SPARE_APP_KB" || fail disk "Zu wenig Platz neben $APP_DIR"
  enough_space "$DATA_DIR" "$SPARE_DATA_KB" || fail disk "Zu wenig Platz in $DATA_DIR"
  fetch "$REPO/releases/download/$TAG/layerholm.tar.gz" "$WORK/layerholm.tar.gz" "$M_SIZE" || fail download "Paket nicht vollständig geladen"
  step verify
  [ "$(stat -c %s "$WORK/layerholm.tar.gz")" = "$M_SIZE" ] || fail checksum "Größe passt nicht"
  [ "$(sha256sum "$WORK/layerholm.tar.gz" | cut -d' ' -f1)" = "$M_SHA" ] || fail checksum "Prüfsumme passt nicht"
  step unpack
  package_safe "$WORK/layerholm.tar.gz" || fail package "Paket enthält unerlaubte Einträge"
  mkdir "$WORK/package"
  tar -xzf "$WORK/layerholm.tar.gz" -C "$WORK/package" --no-same-owner --no-same-permissions || fail package "Paket lässt sich nicht entpacken"
  [ -f "$WORK/package/layerholm/install.sh" ] || fail package "install.sh fehlt im Paket"
  TO="$(head -n 1 "$WORK/package/layerholm/VERSION" 2>/dev/null | tr -d '\r' || true)"
  [ "$(version_parts "$TO" || echo none)" = "$(version_parts "$TAG")" ] || fail package "Das Paket trägt die Version $(safe "$TO"), nicht $TAG"
  # kept: its install.sh offers the way back (--rollback) after the update
  rm -rf "$STATE/package"
  mv "$WORK/package" "$STATE/package"
  head -c 16 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$STATE/ask-nonce"
  chgrp "$APP_GROUP" "$STATE/ask-nonce" 2>/dev/null || true
  chmod 640 "$STATE/ask-nonce"
  rm -f "$STATE/not-ready"
  app_ready || fail "$(cat "$STATE/not-ready")" "Die App wird nicht angehalten"
  step install
  if ! install_run; then
    if [ -f "$STATE/not-ready" ]; then fail "$(cat "$STATE/not-ready")" "Die App wird nicht angehalten"; fi
    if [ "$(installed_version)" = "$FROM" ]; then ROLLED_BACK=true; fi
    fail install "install.sh ist fehlgeschlagen (siehe oben)"
  fi
  [ "$(installed_version)" = "$TO" ] || fail install "Nach install.sh läuft nicht die neue Version"
  STEP=done
  DONE=1
  status ok ""
  log "Fertig: $TO"
  request_drop
}

case "${1:-}" in
  '') run ;;
  ready) app_ready ;;
  *) echo "Aufruf: $0 [ready]" >&2; exit 2 ;;
esac
