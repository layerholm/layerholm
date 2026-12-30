#!/usr/bin/env bash
# Sets up HTTPS for the guest gateway with Caddy (Linux/Proxmox). Call:
#   bash /opt/layerholm/gateway/gateway-https.sh gaeste.meine-domain.de [--dry-run]
# Writes GATEWAY_PROXY=1, GATEWAY_COOKIE_SECURE=1 and GATEWAY_HOST=127.0.0.1 into gateway.env (touching nothing else),
# appends a Caddy block (only if it is missing) and reloads the gateway and Caddy. No tunnel service.
set -euo pipefail

ROOT_DIR="${LAYERHOLM_ROOT:-}"
# Old names (table legacy/aliases-p1.tsv: kind, old, new): environment variable of the file path, folder, settings file, service and switch.
# They stay valid for now: the old folder counts only when the new one is missing, the same for the old file and the old service.
ALIAS_TABLE="${GATEWAY_ALIAS_FILE:-$(cd "$(dirname "$0")" && pwd)/legacy/aliases-p1.tsv}"
# old_of <kind> <new name>: the old name from the table (empty when there is none)
old_of() { [ -f "$ALIAS_TABLE" ] && awk -F'\t' -v k="$1" -v n="$2" '$1 == k && $3 == n { print $2; exit }' "$ALIAS_TABLE"; return 0; }
OLD_FOLDER="$(old_of dir layerholm-gateway)"
OLD_ENV_FILE="$(old_of file gateway.env)"
OLD_ENV_VAR="$(old_of env GATEWAY_ENV)"
OLD_SERVICE="$(old_of service layerholm-gateway)"
OLD_SWITCH="$(old_of flag --dry-run)"
GATEWAY_FOLDER="$ROOT_DIR/var/lib/layerholm-gateway"
[ -z "$OLD_FOLDER" ] || [ -d "$GATEWAY_FOLDER" ] || [ ! -d "$ROOT_DIR/var/lib/$OLD_FOLDER" ] || GATEWAY_FOLDER="$ROOT_DIR/var/lib/$OLD_FOLDER"
OLD_ENV_VALUE=""
[ -z "$OLD_ENV_VAR" ] || OLD_ENV_VALUE="$(printenv "$OLD_ENV_VAR" || true)"
ENV_GATEWAY="${GATEWAY_ENV:-${OLD_ENV_VALUE:-$GATEWAY_FOLDER/gateway.env}}"
ENV_OLD="$(dirname "$ENV_GATEWAY")/${OLD_ENV_FILE:-gateway.env}"
if [ -n "$OLD_ENV_FILE" ] && [ ! -e "$ENV_GATEWAY" ] && [ -f "$ENV_OLD" ] && [ ! -L "$ENV_OLD" ]; then
  echo "Hinweis: Die Datei $OLD_ENV_FILE ist veraltet, bitte in gateway.env umbenennen (install.sh macht das beim Update); sie gilt vorerst weiter." >&2
  ENV_GATEWAY="$ENV_OLD"
fi
SERVICE=layerholm-gateway
if [ -n "$OLD_SERVICE" ] && command -v systemctl >/dev/null 2>&1 && [ -z "$ROOT_DIR" ] && ! systemctl cat layerholm-gateway >/dev/null 2>&1 && systemctl cat "$OLD_SERVICE" >/dev/null 2>&1; then
  echo "Hinweis: Der Dienst $OLD_SERVICE ist veraltet (jetzt layerholm-gateway); install.sh stellt ihn beim Update um." >&2
  SERVICE="$OLD_SERVICE"
fi
CADDYFILE="${CADDYFILE:-$ROOT_DIR/etc/caddy/Caddyfile}"
DOMAIN="${1:-}"
DRY_RUN=0
# Switch --dry-run (R32 E1c-a); the old name from the table still works, the script names the new one.
if [ -n "$OLD_SWITCH" ] && [ "${2:-}" = "$OLD_SWITCH" ]; then
  echo "Hinweis: Der Schalter $OLD_SWITCH ist veraltet, bitte --dry-run verwenden (der alte Name gilt vorerst weiter)." >&2
  # Note for More > Status (never an error)
  { d="${DATA_DIR:-$ROOT_DIR/var/lib/layerholm}"; [ -n "$d" ] && [ -d "$d" ] && [ ! -L "$d/legacy-names.tsv" ] && printf '%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$OLD_SWITCH" "--dry-run" >> "$d/legacy-names.tsv"; } 2>/dev/null || true
  set -- "$1" --dry-run
fi
[ "${2:-}" = "--dry-run" ] && DRY_RUN=1

fail() { echo "FEHLER: $*" >&2; exit 1; }
[ -n "$DOMAIN" ] || fail "Domain fehlt. Beispiel: bash gateway-https.sh gaeste.meine-domain.de"
case "$DOMAIN" in
  *[!A-Za-z0-9.-]*|.*|*..*|-*) fail "Die Domain sieht nicht gültig aus: $DOMAIN" ;;
  *.*) ;;
  *) fail "Die Domain braucht mindestens einen Punkt: $DOMAIN" ;;
esac
[ -L "$ENV_GATEWAY" ] && fail "$ENV_GATEWAY ist ein Link. Der Ordner gehört dem Gast-Zugang; ein Link dort könnte root auf fremde Dateien lenken."
[ -f "$ENV_GATEWAY" ] || fail "Die Einstellungsdatei des Gast-Zugangs fehlt ($ENV_GATEWAY). Zuerst die App mit install.sh einrichten."

# set_line works on a copy ($WORK_FILE) in a file owned by root; only at the end mv (rename does not follow a link) replaces gateway.env
# Old names (lib/legacy-env.tsv, copy of shared/legacy-env.tsv): if an older gateway.env still holds the old name, exactly that line is switched to the new one
LEGACY_TSV="${LEGACY_ENV_FILE:-$(cd "$(dirname "$0")" && pwd)/lib/legacy-env.tsv}"
set_line() { # name value: replaces or adds the line
  local n="$1" w="$2" old=""
  [ -f "$LEGACY_TSV" ] && old="$(awk -F'\t' -v n="$1" '$1 !~ /^#/ && $2 == n { print $1; exit }' "$LEGACY_TSV")"
  if [ -n "$old" ] && ! grep -Eq "^[[:space:]]*$n[[:space:]]*=" "$WORK_FILE" && grep -Eq "^[[:space:]]*$old[[:space:]]*=" "$WORK_FILE"; then
    sed -i -E "s|^[[:space:]]*$old[[:space:]]*=.*|$n=$w|" "$WORK_FILE"
  elif grep -Eq "^[[:space:]]*$n[[:space:]]*=" "$WORK_FILE"; then
    sed -i -E "s|^[[:space:]]*$n[[:space:]]*=.*|$n=$w|" "$WORK_FILE"
  else
    printf '%s=%s\n' "$n" "$w" >> "$WORK_FILE"
  fi
}

# header_up overwrites X-Forwarded-For with the address Caddy sees (Caddy v2): without it some proxies only append, and a guest from outside could pass as a
# home network address with a self-sent header. The gateway trusts the last address of the chain.
BLOCK="$DOMAIN {
    reverse_proxy 127.0.0.1:3100 {
        header_up X-Forwarded-For {remote_host}
    }
}"

if [ "$DRY_RUN" = 1 ]; then
  echo "Trockenlauf: Es würde in $ENV_GATEWAY GATEWAY_PROXY=1, GATEWAY_COOKIE_SECURE=1, GATEWAY_HOST=127.0.0.1 gesetzt."
  echo "Es würde an $CADDYFILE angehängt (falls noch nicht vorhanden):"
  echo "$BLOCK"
  exit 0
fi

# Stop the gateway so it cannot swap the file for a link while it is read (it is restarted below)
if command -v systemctl >/dev/null 2>&1 && [ -z "$ROOT_DIR" ]; then systemctl stop "$SERVICE" 2>/dev/null || true; fi
[ -L "$ENV_GATEWAY" ] && fail "$ENV_GATEWAY ist ein Link."
WORK_FILE="$(mktemp)"
trap 'rm -f "$WORK_FILE"' EXIT
cat "$ENV_GATEWAY" > "$WORK_FILE"
set_line GATEWAY_PROXY 1
set_line GATEWAY_COOKIE_SECURE 1
set_line GATEWAY_HOST 127.0.0.1
chown --reference="$ENV_GATEWAY" "$WORK_FILE" 2>/dev/null || true
chmod 600 "$WORK_FILE"
mv -f "$WORK_FILE" "$ENV_GATEWAY"

if [ -f "$CADDYFILE" ] && grep -Fq "reverse_proxy 127.0.0.1:3100" "$CADDYFILE"; then
  echo "Caddy leitet schon auf 127.0.0.1:3100 weiter; der Caddyfile bleibt unverändert."
  grep -Eq "^([^#]*[[:space:],/])?${DOMAIN//./\\.}(:443)?[[:space:]]*(,|\{)" "$CADDYFILE" || OTHER_DOMAIN=1
  if ! grep -Fq "header_up X-Forwarded-For" "$CADDYFILE"; then
    echo "WARNUNG: Im vorhandenen Caddy-Block fehlt 'header_up X-Forwarded-For {remote_host}'. Trage die Zeile von Hand in den reverse_proxy-Block des Gast-Zugangs ein:" >&2
    echo "    reverse_proxy 127.0.0.1:3100 { header_up X-Forwarded-For {remote_host} }" >&2
  fi
else
  mkdir -p "$(dirname "$CADDYFILE")"
  printf '\n%s\n' "$BLOCK" >> "$CADDYFILE"
  echo "Caddy-Block für $DOMAIN angehängt."
fi

if command -v systemctl >/dev/null 2>&1 && [ -z "$ROOT_DIR" ]; then
  systemctl restart "$SERVICE" || echo "WARNUNG: Der Gast-Zugang ließ sich nicht neu starten." >&2
  systemctl reload caddy 2>/dev/null || echo "Hinweis: Caddy ist nicht aktiv; installiere ihn (WITH_PROXY=1 bash install.sh) und lade ihn neu." >&2
fi
if [ "${OTHER_DOMAIN:-0}" = 1 ]; then
  fail "Noch nicht fertig: Im Caddyfile steht eine andere Adresse. Trage in $CADDYFILE über der Weiterleitung auf Port 3100 $DOMAIN ein und lade Caddy neu."
fi
echo "Fertig. Port 3100 ist nur über https://$DOMAIN erreichbar. Im Router nur 443 weiterleiten, nie 3100 oder 3101."
