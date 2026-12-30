#!/usr/bin/env bash
# HTTPS for Layerholm with a real certificate (Let's Encrypt) – for many providers.
#
#  A) DNS check through the interface of your DNS/DynDNS provider (acme.sh):
#     NOTHING is opened on the router, the app stays in the home network. Renews itself.
#  B) Caddy gets the certificate itself – only if port 443 (and the name) points publicly to Layerholm.
#  C) Your own certificate files (e.g. from the host or a firewall) – renewal by hand.
#
# Call in the container as root:  bash layerholm/https-setup.sh  [provider]
# Run again = change name/provider or fetch the certificate again.
set -euo pipefail
export LANG=C.UTF-8 LC_ALL=C.UTF-8   # a language the machine does not know makes apt and perl warn (as in install.sh)

ACME="${ACME:-/root/.acme.sh/acme.sh}"
ACME_HOME="$(dirname "$ACME")"
CERT_DIR="${CERT_DIR:-/etc/caddy/certs}"
CF="${CADDYFILE:-/etc/caddy/Caddyfile}"
# File name of the certificates: layerholm.crt and layerholm.key
CERT_BASE=layerholm
TEST_RUN="${LAYERHOLM_TEST:-}"
if [ -z "$TEST_RUN" ] && [ "$(id -u)" -ne 0 ]; then echo "Bitte als root ausführen (sudo -i)."; exit 1; fi
# This script sets up HTTPS through Caddy. Caddy has been optional since 25.11.2026 (install.sh WITH_PROXY=1).
if [ -z "$TEST_RUN" ] && ! command -v caddy >/dev/null 2>&1; then
  echo "Caddy ist nicht installiert. Entweder erst Caddy einrichten:  WITH_PROXY=1 bash layerholm/install.sh"
  echo "oder HTTPS in deinem eigenen Reverse-Proxy einrichten (Nginx Proxy Manager, Traefik, NAS). Siehe Heft „Installation und Einrichtung“, Kapitel 11."
  exit 1
fi
ENV_FILE=/etc/default/layerholm
APP_PORT="$(grep -E '^PORT=' "$ENV_FILE" 2>/dev/null | cut -d= -f2 || true)"; APP_PORT="${APP_PORT:-3000}"
IP="$(hostname -I 2>/dev/null | awk '{print $1}')"; IP="${IP:-<IP von Layerholm>}"

# ---------------------------------------------------------------- Providers
# ID | display name | acme.sh hook | kind (wild = DynDNS with one TXT per host → certificate *.host) | variables (name~question~secret;…)
PROVIDERS=(
  "ddnss|ddnss.de|dns_ddnss|wild|DDNSS_Token~Update-Key~1"
  "duckdns|DuckDNS (duckdns.org)|dns_duckdns|wild|DuckDNS_Token~Token~1"
  "desec|deSEC (dedyn.io, auch eigene Domain)|dns_desec|exact|DEDYN_TOKEN~Token~1"
  "dynv6|dynv6 (dynv6.net, auch eigene Domain)|dns_dynv6|exact|DYNV6_TOKEN~HTTP-Token~1"
  "dynu|Dynu (dynu.com)|dns_dynu|exact|Dynu_ClientId~Client-ID~0;Dynu_Secret~Secret~1"
  "cloudflare|Cloudflare (eigene Domain)|dns_cf|exact|CF_Token~API-Token (Recht: Zone › DNS › Bearbeiten)~1;CF_Zone_ID~Zone-ID (Übersichtsseite der Domain, rechts unten)~0"
  "ionos|IONOS (eigene Domain)|dns_ionos|exact|IONOS_PREFIX~API-Präfix (öffentlicher Teil)~0;IONOS_SECRET~API-Secret~1"
  "hetzner|Hetzner Cloud DNS (eigene Domain)|dns_hetznercloud|exact|HETZNER_TOKEN~API-Token (Lesen & Schreiben)~1"
  "inwx|INWX (eigene Domain)|dns_inwx|exact|INWX_User~Benutzername~0;INWX_Password~Passwort~1"
  "netcup|netcup (eigene Domain)|dns_netcup|exact|NC_CID~Kundennummer~0;NC_Apikey~API-Key~1;NC_Apipw~API-Passwort~1"
  "kas|all-inkl / KAS (eigene Domain)|dns_kas|exact|KAS_Login~KAS-Login (z. B. w0123456)~0;KAS_Authdata~KAS-Passwort~1"
  "porkbun|Porkbun (eigene Domain)|dns_porkbun|exact|PORKBUN_API_KEY~API-Key~1;PORKBUN_SECRET_API_KEY~Secret-Key~1"
  "owndomain|Eigene Domain OHNE DNS-Schnittstelle (z. B. DomainFactory, Strato), kostenlos über DuckDNS, dynv6 oder deSEC|-|alias|"
  "andere|Anderer Anbieter mit acme.sh-Unterstützung (über 150, Liste: github.com/acmesh-official/acme.sh/wiki/dnsapi)|?|exact|"
  "caddy|Caddy holt das Zertifikat selbst (nur mit Portfreigabe 443 und öffentlichem Namen)|-|exact|"
  "files|Eigene Zertifikat-Dateien (vom Hoster, Firewall …; ohne Schnittstelle, z. B. Strato, No-IP)|-|exact|"
)

echo "HTTPS für Layerholm"
echo "===================="
echo "Wo liegt dein Name (Domain bzw. DynDNS-Adresse)?"
CHOICE="${1:-}"
# Old provider names still work: table legacy/aliases-p1.tsv (kind arg), looked up next to this script.
LEGACY_TABLE="$(dirname "$0")/legacy/aliases-p1.tsv"
if [ -n "$CHOICE" ] && [ -f "$LEGACY_TABLE" ]; then
  while IFS=$'\t' read -r kind old new _ || [ -n "$kind" ]; do
    if [ "$kind" = arg ] && [ "$old" = "$CHOICE" ]; then CHOICE="$new"; echo "Hinweis: $old ist veraltet, bitte $new verwenden (der alte Name gilt vorerst weiter)."; fi
  done < "$LEGACY_TABLE"
fi
if [ -z "$CHOICE" ]; then
  i=1; for p in "${PROVIDERS[@]}"; do IFS='|' read -r _ label _ _ _ <<<"$p"; printf '  %2d) %s\n' "$i" "$label"; i=$((i+1)); done
  read -rp "Nummer: " NR
  [[ "$NR" =~ ^[0-9]+$ ]] && [ "$NR" -ge 1 ] && [ "$NR" -le "${#PROVIDERS[@]}" ] || { echo "Ungültige Auswahl."; exit 1; }
  P="${PROVIDERS[$((NR-1))]}"
else
  P=""; for p in "${PROVIDERS[@]}"; do [ "${p%%|*}" = "$CHOICE" ] && P="$p"; done
  [ -n "$P" ] || { echo "Unbekannter Anbieter: $CHOICE"; exit 1; }
fi
IFS='|' read -r ID LABEL HOOK KIND VARS <<<"$P"
echo "→ $LABEL"; echo

clean() { echo "$1" | tr 'A-Z' 'a-z' | sed 's#^[a-z]*://##; s#/.*##; s#:.*##; s/^ *//; s/ *$//'; }
valid() { [[ "$1" =~ ^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$ ]]; }

# ---------------------------------------------------------------- Name
if [ "$KIND" = "wild" ]; then
  case "$ID" in
    ddnss) echo "Vorher im ddnss-Kundenbereich beim Host die Optionen \"Wildcard\" und \"TXT\" einschalten." ;;
    duckdns) echo "DuckDNS: Token steht oben auf duckdns.org nach der Anmeldung." ;;
  esac
  read -rp "Dein Hostname beim Anbieter (z. B. meinname.${ID}.$([ "$ID" = duckdns ] && echo org || echo de)): " BASE
  BASE="$(clean "$BASE")"; valid "$BASE" || { echo "Das ist kein gültiger Name: $BASE"; exit 1; }
  if [ "$ID" = ddnss ] && ! [[ "$BASE" =~ ^[a-z0-9-]+\.(ddnss|dyn-ip24|dyndns|dyn|dyndns1|home-webserver|myhome-server|dynip)\.[a-z.]+$ ]]; then
    echo "Das sieht nicht nach einem ddnss-Hostnamen aus: $BASE"; exit 1; fi
  if [ "$ID" = duckdns ] && ! [[ "$BASE" =~ ^[a-z0-9-]+\.duckdns\.org$ ]]; then echo "Bitte so: meinname.duckdns.org"; exit 1; fi
  echo "Name für die App. Die Adresse wird dann <Name>.$BASE."
  echo "Ist der Hostname selbst schon die Adresse (z. B. meinname.ddnss.de), hier ein Minus (-) eingeben."
  read -rp "Name für die App [layerholm]: " SUB
  if [ "$SUB" = "-" ]; then
    # own host only for Layerholm: certificate exactly for this name (TXT record on the host itself)
    NAME="$BASE"; CERT_NAME="$BASE"
  else
    SUB="$(clean "${SUB:-layerholm}")"; [[ "$SUB" =~ ^[a-z0-9-]+$ ]] || { echo "Nur Buchstaben, Ziffern und Bindestrich."; exit 1; }
    NAME="$SUB.$BASE"; CERT_NAME="*.$BASE"
  fi
else
  read -rp "Volle Adresse der App (z. B. layerholm.meine-domain.de): " NAME
  NAME="$(clean "$NAME")"; valid "$NAME" || { echo "Das ist kein gültiger Name: $NAME"; exit 1; }
  CERT_NAME="$NAME"
fi

# Detour for domains without a DNS interface: Let's Encrypt follows a CNAME for _acme-challenge to a free
# deSEC name; there acme.sh sets the check record through the interface (acme.sh "--challenge-alias").
ALIAS=""; ALIAS_MODE=""; CNAME_TARGET=""
if [ "$KIND" = "alias" ]; then
  # Per service: acme.sh hook and credentials. All three answer _acme-challenge.<name> with the TXT that was set
  # (for DuckDNS this is exactly the normal way for myname.duckdns.org) → uniformly "--challenge-alias".
  echo
  echo "Über welchen kostenlosen Dienst?"
  echo "   1) DuckDNS (duckdns.org): Anmeldung z. B. mit Google oder GitHub, Name wie meinname.duckdns.org, Token oben auf der Seite"
  echo "   2) dynv6 (dynv6.com): Anmeldung mit E-Mail, Zone wie meinname.dynv6.net, unter „Keys“ einen HTTP-Token"
  echo "   3) deSEC (desec.io): Name wie meinname.dedyn.io, Token unter „Token Management“"
  read -rp "Nummer [1]: " SVC
  case "${SVC:-1}" in
    1) HOOK=dns_duckdns; VARS="DuckDNS_Token~DuckDNS-Token~1"; ALIAS_MODE=--challenge-alias; ID=duckdns ;;
    2) HOOK=dns_dynv6; VARS="DYNV6_TOKEN~dynv6-HTTP-Token~1"; ALIAS_MODE=--challenge-alias ;;
    3) HOOK=dns_desec; VARS="DEDYN_TOKEN~deSEC-Token~1"; ALIAS_MODE=--challenge-alias ;;
    *) echo "Ungültige Auswahl."; exit 1 ;;
  esac
  read -rp "Dein Name bei diesem Dienst (z. B. meinname.duckdns.org): " ALIAS
  ALIAS="$(clean "$ALIAS")"; valid "$ALIAS" || { echo "Das ist kein gültiger Name: $ALIAS"; exit 1; }
  CNAME_TARGET="_acme-challenge.$ALIAS"
  echo
  echo "Jetzt bei deinem Domain-Anbieter EINEN Eintrag anlegen (nur einmal nötig):"
  echo "    Name:  _acme-challenge.${NAME}     (oft nur „_acme-challenge.${NAME%%.*}“ eintragen)"
  echo "    Typ:   CNAME"
  echo "    Ziel:  ${CNAME_TARGET}"
  read -rp "Eingetragen? Dann Enter (es kann ein paar Minuten dauern, bis er überall gilt) " _
  if command -v getent >/dev/null 2>&1 && ! getent hosts "_acme-challenge.${NAME}" >/dev/null 2>&1; then
    echo "    (Hinweis: der Eintrag ist hier noch nicht zu sehen. Das ist bei CNAME ohne Ziel-Adresse normal und meist kein Problem.)"
  fi
fi

# Ask for secrets hidden, but show start, end and length for control – otherwise you never see whether
# pasting worked (e.g. one character too few copied). Output of the questions on stderr, value on stdout.
ask_secret() {
  local ask="$1" val ok
  while true; do
    read -rsp "$ask (wird beim Tippen nicht angezeigt): " val; echo >&2
    val="$(printf '%s' "$val" | tr -d '[:space:]')"   # remove spaces/line ends from copying
    [ -z "$val" ] && { printf ''; return; }
    if [ "${#val}" -gt 8 ]; then echo "    Eingegeben: ${val:0:4}…${val: -4} (${#val} Zeichen)" >&2
    else echo "    Eingegeben: ${#val} Zeichen" >&2; fi
    read -rp "    Stimmt das? [J/n] " ok
    [[ "$ok" =~ ^[nN] ]] || { printf '%s' "$val"; return; }
  done
}
# DuckDNS: check token and name right away (sets only a test TXT that acme.sh overwrites right away). DuckDNS
# answers only "KO" for a wrong token or a foreign name – better to say it clearly here than later in the acme.sh log.
check_duckdns() {
  local sub="${ALIAS:-$BASE}" answer
  sub="${sub%.duckdns.org}"; sub="${sub##*.}"
  # the address holds the token: over stdin, so that it is not in the process list
  answer="$(printf 'url = "https://www.duckdns.org/update?domains=%s&token=%s&txt=layerholm-test"\n' "$sub" "$DuckDNS_Token" | curl -fsS -K - 2>/dev/null || true)"
  if [ "$answer" = "OK" ]; then echo "    DuckDNS: Token und Name „${sub}.duckdns.org“ passen."; return; fi
  echo "    DuckDNS lehnt ab: Token passt nicht zum Namen „${sub}.duckdns.org“ (Token frisch von duckdns.org kopieren,"
  echo "    Name muss dort in deiner Liste stehen)."
  TOKEN_PROMPT="DuckDNS-Token noch einmal"; DuckDNS_Token="$(ask_secret "$TOKEN_PROMPT")"; export DuckDNS_Token
  [ -n "$DuckDNS_Token" ] || { echo "Ohne passenden Token geht es nicht."; exit 1; }
  check_duckdns
}

# old name (from an earlier run) – if the new certificate covers it, it stays as a second name
covered() { local n="$1"; [ "$n" = "$CERT_NAME" ] && return 0; [[ "$CERT_NAME" == \*.* ]] && [[ "$n" == *".${CERT_NAME#\*.}" ]] && [[ "${n%".${CERT_NAME#\*.}"}" != *.* ]]; }

# no longer renew earlier acme.sh certificates for Layerholm (other name) – they would overwrite the new files
forget_old_acme() {
  local keep="$1" conf old
  for conf in "$ACME_HOME"/*/*.conf; do
    [ -f "$conf" ] || continue
    grep -q "$CERT_DIR/$CERT_BASE.crt" "$conf" 2>/dev/null || continue
    old="$(sed -n "s/^Le_Domain='\(.*\)'$/\1/p" "$conf" | head -n1)"
    [ -n "$old" ] && [ "$old" != "$keep" ] || continue
    echo "    altes Zertifikat $old wird nicht mehr erneuert"
    [ -x "$ACME" ] && { "$ACME" --remove -d "$old" --ecc >/dev/null 2>&1 || "$ACME" --remove -d "$old" >/dev/null 2>&1 || true; }
  done
}

mkdir -p "$CERT_DIR"
# Every run writes the same two files. A copy of the present ones keeps an earlier address working that the new certificate does not cover.
FORMER_CERT="$CERT_DIR/$CERT_BASE-former-$(date +%Y%m%d%H%M%S)"
if [ -f "$CERT_DIR/$CERT_BASE.crt" ] && [ -f "$CERT_DIR/$CERT_BASE.key" ]; then
  cp -p "$CERT_DIR/$CERT_BASE.crt" "$FORMER_CERT.crt"; cp -p "$CERT_DIR/$CERT_BASE.key" "$FORMER_CERT.key"
fi
TLS_LINE=""
# ---------------------------------------------------------------- Fetch the certificate
if [ "$ID" = "caddy" ]; then
  echo
  echo "Achtung: Dafür muss $NAME im Internet auf deinen Anschluss zeigen und am Router Port 443"
  echo "auf $IP weitergeleitet sein. Dann ist Layerholm von außen erreichbar. Lies vorher im Heft"
  echo "„Installation und Einrichtung“ Kapitel 11 (Zwei-Faktor, „Zugriff von außen“). Ohne Portfreigabe lieber eine DNS-Variante nehmen."
  read -rp "Trotzdem so einrichten? [j/N] " OK; [[ "$OK" =~ ^[jJyY] ]] || exit 1
  forget_old_acme ""
  TLS_LINE=""   # Caddy takes care of it itself
elif [ "$ID" = "files" ]; then
  read -rp "Pfad zur Zertifikat-Datei (PEM, mit Zwischenzertifikaten, z. B. fullchain.pem): " SRC_CRT
  read -rp "Pfad zum privaten Schlüssel (PEM, z. B. privkey.pem): " SRC_KEY
  [ -r "$SRC_CRT" ] && [ -r "$SRC_KEY" ] || { echo "Datei nicht gefunden oder nicht lesbar."; exit 1; }
  grep -q "BEGIN CERTIFICATE" "$SRC_CRT" || { echo "Das ist keine PEM-Zertifikatsdatei: $SRC_CRT"; exit 1; }
  grep -q "PRIVATE KEY" "$SRC_KEY" || { echo "Das ist kein PEM-Schlüssel: $SRC_KEY"; exit 1; }
  if command -v openssl >/dev/null 2>&1; then
    [ -n "$(openssl x509 -in "$SRC_CRT" -noout -checkhost "$NAME" 2>/dev/null | grep "does match")" ] \
      || echo "Hinweis: Das Zertifikat scheint nicht für $NAME ausgestellt zu sein. Der Browser wird warnen."
    END="$(openssl x509 -in "$SRC_CRT" -noout -enddate 2>/dev/null | cut -d= -f2 || true)"; [ -n "$END" ] && echo "Gültig bis: $END"
  fi
  forget_old_acme ""
  install -m 640 "$SRC_CRT" "$CERT_DIR/$CERT_BASE.crt"; install -m 640 "$SRC_KEY" "$CERT_DIR/$CERT_BASE.key"
  chown root:caddy "$CERT_DIR"/"$CERT_BASE".* 2>/dev/null || true
  TLS_LINE="	tls $CERT_DIR/$CERT_BASE.crt $CERT_DIR/$CERT_BASE.key"
else
  if [ "$HOOK" = "?" ]; then
    echo "Den Namen des Anbieters bei acme.sh findest du in der Liste (z. B. dns_gandi_livedns)."
    read -rp "acme.sh-Name (dns_…): " HOOK
    [[ "$HOOK" =~ ^dns_[a-z0-9_]+$ ]] || { echo "Ungültiger Name: $HOOK"; exit 1; }
    echo "Jetzt die Zugangsdaten als NAME=WERT, wie in der Liste angegeben, eine je Zeile, leere Zeile = fertig."
    echo "(Die Eingabe wird nicht angezeigt.)"
    while true; do
      read -rsp "> " LINE; echo
      [ -z "$LINE" ] && break
      [[ "$LINE" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]] || { echo "Bitte so: NAME=WERT"; continue; }
      export "${BASH_REMATCH[1]}=${BASH_REMATCH[2]}"
    done
  else
    IFS=';' read -ra SPECS <<<"$VARS"
    for spec in "${SPECS[@]}"; do
      IFS='~' read -r vname ask secret <<<"$spec"
      if [ "$secret" = "1" ]; then val="$(ask_secret "$ask")"; else read -rp "$ask: " val; fi
      if [ -z "$val" ]; then
        echo "Ohne $ask geht es nicht."; exit 1
      fi
      export "$vname=$val"
    done
    [ "$ID" = "kas" ] && export KAS_Authtype=plain
    [ "$HOOK" = "dns_duckdns" ] && check_duckdns
  fi

  echo "==> acme.sh (holt und erneuert das Zertifikat)"
  if [ ! -x "$ACME" ]; then
    command -v curl >/dev/null 2>&1 && command -v crontab >/dev/null 2>&1 || apt-get install -y -qq curl cron >/dev/null
    curl -fsSL https://get.acme.sh | sh >/dev/null
  fi
  "$ACME" --set-default-ca --server letsencrypt >/dev/null

  forget_old_acme "$CERT_NAME"


  SLEEP=()
  case "$ID" in ddnss) SLEEP=(--dnssleep 150) ;; duckdns) SLEEP=(--dnssleep 120) ;; owndomain) SLEEP=(--dnssleep 90) ;; esac
  ALIAS_ARGS=(); [ -n "$ALIAS" ] && ALIAS_ARGS=("$ALIAS_MODE" "$ALIAS")
  echo "==> Zertifikat für $CERT_NAME holen (dauert 1–3 Minuten)"
  rc=0; "$ACME" --issue --dns "$HOOK" -d "$CERT_NAME" "${ALIAS_ARGS[@]}" "${SLEEP[@]}" --keylength ec-256 || rc=$?
  if [ "$rc" -ne 0 ] && [ "$rc" -ne 2 ]; then   # 2 = still valid, nothing to do
    echo "Zertifikat konnte nicht geholt werden. Häufig: Zugangsdaten vertippt, API beim Anbieter nicht freigeschaltet"
    [ "$ID" = ddnss ] && echo "oder bei ddnss die Optionen Wildcard/TXT nicht eingeschaltet."
    [ -n "$ALIAS" ] && echo "oder der CNAME _acme-challenge.$NAME → $CNAME_TARGET fehlt bzw. gilt noch nicht (ein paar Minuten warten, Skript neu starten)."
    echo "Details: $ACME_HOME/acme.sh.log"; exit 1
  fi
  "$ACME" --install-cert -d "$CERT_NAME" --ecc \
    --key-file "$CERT_DIR/$CERT_BASE.key" --fullchain-file "$CERT_DIR/$CERT_BASE.crt" \
    --reloadcmd "chown root:caddy $CERT_DIR/$CERT_BASE.*; chmod 640 $CERT_DIR/$CERT_BASE.*; systemctl reload caddy" >/dev/null
  chown root:caddy "$CERT_DIR"/"$CERT_BASE".* 2>/dev/null || true; chmod 640 "$CERT_DIR"/"$CERT_BASE".*
  TLS_LINE="	tls $CERT_DIR/$CERT_BASE.crt $CERT_DIR/$CERT_BASE.key"
fi

# Marker of the blocks with earlier addresses; BEFORE is the marker older versions of this script wrote (table legacy/aliases-p1.tsv, kind marker).
FORMER=layerholm-https-former
BEFORE="$(awk -F '\t' -v n="$FORMER" '$1 == "marker" && $3 == n { print $2; exit }' "$LEGACY_TABLE" 2>/dev/null | tr -d '\r')"
BEFORE="${BEFORE:-$FORMER}"
# Blocks from earlier runs as lines "names<TAB>tls line" (only blocks with their own certificate)
old_https_blocks() {
  sed -n -e '/# layerholm-https-start/,/# layerholm-https-end/p' \
         -e "/# $FORMER-start/,/# $FORMER-end/p" -e "/# $BEFORE-start/,/# $BEFORE-end/p" "$CF" 2>/dev/null \
    | awk '/^[^#].* \{$/ { sub(/ \{$/, ""); names = $0; tls = ""; next }
           /^[ \t]*tls / { tls = $0; next }
           /^\}/ { if (names != "" && tls != "") print names "\t" tls; names = "" }'
}
# Caddy blocks for old names that are neither the new name nor covered by the new certificate
old_blocks_to_keep() {
  local names tls keep n crt key
  while IFS=$'\t' read -r names tls; do
    read -r _ crt key _ <<<"$tls"
    [ -f "$crt" ] && [ -f "$key" ] || continue   # without certificate files Caddy cannot serve the name
    if [ "$crt" = "$CERT_DIR/$CERT_BASE.crt" ]; then   # these files hold the new certificate by now: take the copy made before
      crt="$FORMER_CERT.crt"; key="$FORMER_CERT.key"; tls="tls $crt $key"
      [ -f "$crt" ] || continue
    fi
    keep=""
    set -f
    for n in $(echo "$names" | tr ',' ' '); do
      [ "$n" = "$NAME" ] && continue
      covered "$n" && continue
      keep="${keep:+$keep, }$n"
    done
    set +f
    # an if, not "&&": the last command of the loop is the result of the function, and set -e would end the script when nothing is kept
    if [ -n "$keep" ]; then
      printf '%s {\n\t%s\n\treverse_proxy 127.0.0.1:%s\n}\n' "$keep" "$(echo "$tls" | sed 's/^[ \t]*//')" "$APP_PORT"
    fi
  done < <(old_https_blocks)
}

# ---------------------------------------------------------------- Caddy
echo "==> Caddy: https://$NAME"
OLD_NAMES=""
if [ "$ID" != "caddy" ]; then
  set -f # do not resolve names like *.example.de as file patterns
  for n in $(sed -n -e '/# layerholm-https-start/,/# layerholm-https-end/p' "$CF" \
      | grep -E '^[a-z0-9.*, -]+ \{' | sed 's/ {$//' | tr ',' '\n' | sed 's/^ *//; s/ *$//' | sort -u); do
    [ -n "$n" ] && [ "$n" != "$NAME" ] && covered "$n" && OLD_NAMES="${OLD_NAMES:+$OLD_NAMES, }$n"
  done
  set +f
fi
# Old names that the new certificate does NOT cover (e.g. a change from layerholm.myname.ddnss.de to your own
# host): they stay reachable with their previous certificate as long as its files exist – otherwise printed
# QR lids and bookmarks with the old address would stop working. acme.sh keeps renewing the old certificate.
KEEP_BLOCKS="$(old_blocks_to_keep)"
cp -p "$CF" "$CF.before-https" 2>/dev/null || true
sed -i -e '/# layerholm-https-start/,/# layerholm-https-end/d' \
       -e "/# $FORMER-start/,/# $FORMER-end/d" -e "/# $BEFORE-start/,/# $BEFORE-end/d" "$CF"
{
  echo "# layerholm-https-start (von https-setup.sh, $ID – wird beim nächsten Lauf ersetzt)"
  echo "$NAME${OLD_NAMES:+, $OLD_NAMES} {"
  [ -n "$TLS_LINE" ] && echo "$TLS_LINE"
  echo "	reverse_proxy 127.0.0.1:$APP_PORT"
  echo "}"
  echo "# layerholm-https-end"
  if [ -n "$KEEP_BLOCKS" ]; then
    echo "# $FORMER-start (frühere Adressen mit ihrem eigenen Zertifikat – bleiben bei jedem Lauf erhalten)"
    printf '%s\n' "$KEEP_BLOCKS"
    echo "# $FORMER-end"
  fi
} >> "$CF"
if ! caddy validate --config "$CF" --adapter caddyfile >/dev/null 2>&1; then
  cp -p "$CF.before-https" "$CF" 2>/dev/null || true
  echo "Caddyfile wäre fehlerhaft, alte Fassung wiederhergestellt. Prüfen: caddy validate --config $CF"; exit 1
fi
systemctl reload caddy || systemctl restart caddy
if grep -Fq "$FORMER_CERT.crt" "$CF"; then
  echo "Hinweis: Die frühere Adresse bleibt mit ihrem alten Zertifikat erreichbar. Es wird nicht mehr erneuert und läuft nach einiger Zeit ab."
else
  rm -f "$FORMER_CERT.crt" "$FORMER_CERT.key"
fi

echo
echo "Fertig: https://$NAME"
case "$ID" in
  caddy) echo "Caddy holt das Zertifikat beim ersten Aufruf und erneuert es selbst." ;;
  files) echo "Eigene Dateien erneuern sich NICHT selbst: vor Ablauf neue Dateien mit diesem Skript einspielen." ;;
  *) echo "Das Zertifikat erneuert sich alle 60 Tage selbst (acme.sh). Zugangsdaten liegen nur auf diesem Rechner." ;;
esac
if [ "$ID" != "caddy" ]; then
  echo
  echo "Jetzt muss der Name zu Hause auf Layerholm zeigen. Eine Möglichkeit reicht:"
  echo "  • empfohlen: beim Anbieter einen A-Eintrag  $NAME → $IP  (FRITZ!Box: DNS-Rebind-Schutz-Ausnahme für den Namen)"
  echo "  • AdGuard Home / Pi-hole: DNS-Umschreibung  $NAME  →  $IP"
  echo "    (nur zuverlässig, wenn der Router KEINEN zweiten DNS-Server hat, sonst ist die Seite zeitweise nicht erreichbar)"
  echo "  • nur ein PC: Zeile \"$IP $NAME\" in der hosts-Datei"
fi
echo "Danach in der App: Einstellungen › Benachrichtigungen & E-Mail › Adresse der App und"
echo "Einstellungen › Lager › QR-Codes und NFC auf https://$NAME setzen."
