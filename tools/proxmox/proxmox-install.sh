#!/usr/bin/env bash
# Create Layerholm as a ready Proxmox container: ONE command in the shell of the Proxmox node.
#
#   Proxmox interface › node (left) › "_ Shell", then:
#     bash proxmox-install.sh                 (the package layerholm.tar.gz lies next to it)
#   or after the release, directly from the internet:
#     bash -c "$(wget -qO- https://github.com/layerholm/layerholm/releases/latest/download/proxmox-install.sh)"
#
# The script asks only a few things (Enter = take the suggestion) and then does everything itself:
#   load a Debian template → create the container (unprivileged, starts with the host) → install Layerholm in it.
# It changes nothing on other containers, VMs or settings of the host.
#
# Without questions (e.g. for tests):  YES=1 CTID=110 bash proxmox-install.sh
# More defaults: CT_NAME, RAM (MB), DISK (GB), CORES, BRIDGE, STORAGE, PACKAGE (path), LAYERHOLM_URL, WITH_PROXY (1 = Caddy),
#   WITH_CLAMD (1 = virus scanner clamd for the guest gateway; then 3072 MB memory and 1024 MB swap instead of 2048 and 512)
# Switches of install.sh that are passed on unchanged (0 or 1): see PASSED_SWITCHES.
set -euo pipefail

say()  { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m!!\033[0m %s\n' "$*"; }
die()  { printf '\033[1;31mFehler:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || die "Bitte als root in der Shell des Proxmox-Knotens ausführen."
command -v pct >/dev/null 2>&1 && command -v pveam >/dev/null 2>&1 || die "Das hier ist kein Proxmox-Host (pct/pveam fehlen). In der Proxmox-Oberfläche: Knoten › Shell."

# Only these names go into the container, and only as 0 or 1: nothing else from the environment of the host reaches install.sh.
PASSED_SWITCHES="NO_SAMBA SMB_FORCE NO_CLAMAV NO_OCR WITH_GATEWAY NO_GATEWAY WITH_UPDATE_HELPER"
SWITCH_ARGS=()
for name in $PASSED_SWITCHES; do
  value="${!name:-}"
  [ -n "$value" ] || continue
  [[ "$value" =~ ^[01]$ ]] || die "$name kann nur 0 oder 1 sein."
  SWITCH_ARGS+=("$name=$value")
done

HERE="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd || pwd)"
URL="${LAYERHOLM_URL:-https://github.com/layerholm/layerholm/releases/latest/download/layerholm.tar.gz}"
PACKAGE="${PACKAGE:-}"
[ -z "$PACKAGE" ] && [ -f "$HERE/layerholm.tar.gz" ] && PACKAGE="$HERE/layerholm.tar.gz"

ask() { # ask VAR "Frage" "Vorschlag"
  local __v="$1" q="$2" def="$3" a=""
  if [ "${YES:-0}" = "1" ] || [ ! -t 0 ]; then printf -v "$__v" '%s' "${!__v:-$def}"; return; fi
  read -r -p "$q [${!__v:-$def}]: " a || true
  printf -v "$__v" '%s' "${a:-${!__v:-$def}}"
}

# ---------- Work out suggestions ----------
NEXTID="$(pvesh get /cluster/nextid 2>/dev/null || echo 200)"
# Storage for container disks: first active one with content "rootdir"; for templates: first one with "vztmpl"
AUTO_STORAGE="$(pvesm status -content rootdir 2>/dev/null | awk 'NR>1 && $3=="active" {print $1; exit}')"
TSTORE="$(pvesm status -content vztmpl 2>/dev/null | awk 'NR>1 && $3=="active" {print $1; exit}')"
[ -n "$AUTO_STORAGE" ] || die "Kein Speicher für Container gefunden (Inhalt „Container“ in Datacenter › Storage)."
[ -n "$TSTORE" ] || die "Kein Speicher für Vorlagen gefunden (Inhalt „Container template“, meist „local“)."
AUTO_BRIDGE="$(ip -o link show type bridge 2>/dev/null | awk -F': ' '{print $2}' | grep -E '^vmbr' | head -1 || true)"   # no vmbr bridge: the suggestion is vmbr0, the script goes on

echo
echo "  Layerholm: neuer Proxmox-Container"
echo "  Enter übernimmt den Vorschlag in Klammern."
echo
ask CTID    "Container-Nummer"            "$NEXTID"
ask CT_NAME "Name (auch für http://<Name>.local)" "layerholm"
ask WITH_CLAMD "Virenscanner clamd für den Gast-Zugang dazu? Braucht rund 1 GB mehr, beim Signatur-Update kurz bis 2 GB (1 = ja, 0 = nein)" "0"
[[ "$WITH_CLAMD" =~ ^[01]$ ]] || die "Bitte 1 oder 0 eingeben."
# App and gateway together need about 170 MB; clamd about 1 GB at rest, briefly up to 1.9 GB while reloading the signatures (bt11-6)
if [ "$WITH_CLAMD" = "1" ]; then RAM_DEFAULT=3072; SWAP=1024; else RAM_DEFAULT=2048; SWAP=512; fi
ask RAM     "Arbeitsspeicher in MB"       "$RAM_DEFAULT"
[[ "$RAM" =~ ^[0-9]+$ ]] || die "Arbeitsspeicher als Zahl in MB eingeben."
if [ "$WITH_CLAMD" = "1" ] && [ "$RAM" -lt 3072 ]; then warn "Mit clamd sind weniger als 3072 MB knapp: beim Nachladen der Signaturen kann der Speicher ausgehen."; fi
ask DISK    "Festplatte in GB"            "16"
ask CORES   "CPU-Kerne"                   "2"
ask STORAGE "Speicher für die Platte"     "$AUTO_STORAGE"
ask BRIDGE  "Netzwerk-Brücke"             "${AUTO_BRIDGE:-vmbr0}"
# The container belongs entirely to Layerholm, so a web server in it disturbs nothing. Whoever already has a reverse proxy
# in the network (Nginx Proxy Manager, Traefik ...) does not need it.
ask WITH_PROXY "Webserver Caddy dazu, damit die Adresse ohne :3000 geht? (1 = ja, 0 = nein)" "0"
[[ "$WITH_PROXY" =~ ^[01]$ ]] || die "Bitte 1 oder 0 eingeben."

[[ "$CTID" =~ ^[0-9]+$ ]] || die "Container-Nummer muss eine Zahl sein."
if pct status "$CTID" >/dev/null 2>&1 || qm status "$CTID" >/dev/null 2>&1; then die "Nummer $CTID ist schon vergeben. Wähle eine andere."; fi
[[ "$CT_NAME" =~ ^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$ ]] || die "Name nur aus Kleinbuchstaben, Ziffern und Bindestrich."

# ---------- Get the package ----------
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
if [ -n "$PACKAGE" ]; then
  [ -f "$PACKAGE" ] || die "Paket nicht gefunden: $PACKAGE"
  cp "$PACKAGE" "$TMP/layerholm.tar.gz"
  say "Paket: $PACKAGE"
else
  say "Neueste Version von Layerholm herunterladen …"
  if command -v wget >/dev/null 2>&1; then wget -qO "$TMP/layerholm.tar.gz" "$URL"; else curl -fsSL -o "$TMP/layerholm.tar.gz" "$URL"; fi
fi
tar -tzf "$TMP/layerholm.tar.gz" layerholm/install.sh >/dev/null 2>&1 || die "Das Paket ist kein Layerholm-Paket (layerholm/install.sh fehlt)."

# ---------- Debian template ----------
say "Debian-Vorlage prüfen …"
pveam update >/dev/null 2>&1 || warn "Die Liste der Vorlagen ließ sich nicht aktualisieren (offline?). Ich nehme, was da ist."
TPL="$(pveam list "$TSTORE" 2>/dev/null | awk '{print $1}' | grep -E 'debian-12-standard_.*_amd64' | sort -V | tail -1 || true)"
if [ -z "$TPL" ]; then
  NAME="$(pveam available --section system 2>/dev/null | awk '{print $2}' | grep -E '^debian-12-standard_.*_amd64' | sort -V | tail -1 || true)"
  [ -n "$NAME" ] || die "Keine Debian-12-Vorlage gefunden."
  say "Lade $NAME …"
  pveam download "$TSTORE" "$NAME" >/dev/null
  TPL="$TSTORE:vztmpl/$NAME"
fi
say "Vorlage: $TPL"

# ---------- Create and start the container ----------
say "Container $CTID ($CT_NAME) anlegen …"
pct create "$CTID" "$TPL" \
  --hostname "$CT_NAME" --cores "$CORES" --memory "$RAM" --swap "$SWAP" \
  --rootfs "$STORAGE:$DISK" \
  --net0 "name=eth0,bridge=$BRIDGE,ip=dhcp,ip6=auto" \
  --unprivileged 1 --features nesting=1 --onboot 1 \
  --description "Layerholm – Filamentlager und 3D-Drucker. Angelegt mit proxmox-install.sh am $(date +%d.%m.%Y)." >/dev/null
pct start "$CTID"

# first_ipv4: first IPv4 address from the output of hostname -I (with ip6=auto an IPv6 address often comes first; http://<IPv6>:3000 would not work)
first_ipv4() { tr " " "\n" | grep -E "^[0-9]+(\.[0-9]+){3}$" | head -1; }

say "Warte auf Netzwerk (bis 5 Minuten, manche Router antworten langsam auf DHCP) …"
IP=""
for _ in $(seq 1 150); do
  IP="$(pct exec "$CTID" -- hostname -I 2>/dev/null | first_ipv4)" || true
  [ -n "$IP" ] && break
  sleep 2
done
[ -n "$IP" ] || die "Der Container bekommt keine IP-Adresse (DHCP im Router an? Brücke $BRIDGE richtig?). Container $CTID bleibt zum Nachsehen stehen."
# wait briefly until DNS works (apt needs it)
for _ in $(seq 1 30); do pct exec "$CTID" -- getent hosts deb.debian.org >/dev/null 2>&1 && break; sleep 2; done

# ---------- Install Layerholm ----------
say "Layerholm installieren (dauert ein paar Minuten) …"
pct push "$CTID" "$TMP/layerholm.tar.gz" /root/layerholm.tar.gz
# C.UTF-8 exists in every Debian template; otherwise apt and perl warn for pages about missing languages (harmless, but confusing)
pct exec "$CTID" -- env LANG=C.UTF-8 LC_ALL=C.UTF-8 DEBIAN_FRONTEND=noninteractive WITH_PROXY="$WITH_PROXY" WITH_CLAMD="$WITH_CLAMD" "${SWITCH_ARGS[@]}" bash -c 'cd /root && rm -rf layerholm && tar -xzf layerholm.tar.gz && bash layerholm/install.sh' 2>&1 \
  | grep -vE '^(perl: warning|locale: Cannot|dpkg-preconfigure: unable|apt-listchanges: Can|	LANGUAGE|	LC_ALL|	LANG|	are supported)' \
  | sed -E '/^(Einrichtungscode für das erste Konto:|   (Adresse:|Fertiger Link|Der Browser fragt)|                         sonst:)/d; s/^(Fertig! Layerholm.*) läuft unter: .*/\1 ist installiert./; s/^/    /'

echo
printf '\033[1;32mFertig!\033[0m Layerholm läuft im Container %s.\n' "$CTID"
echo "  Updates später: neues Paket in den Container kopieren und install.sh erneut ausführen (INSTALLATION.md, Abschnitt „Proxmox und Linux“)."

# Last, so that it is on the screen: address and setup code (the same lines of install.sh are left out above, so each shows once). Only the characters of a code are printed (the file comes out of the container).
CODE="$(pct exec "$CTID" -- head -n 1 /var/lib/layerholm/setup-code.txt 2>/dev/null | tr -cd 'A-Za-z0-9-' || true)"
if [ "$WITH_PROXY" = "1" ]; then ADDRESS="http://$CT_NAME.local   oder   http://$IP"; else ADDRESS="http://$CT_NAME.local:3000   oder   http://$IP:3000"; fi
echo
echo "  ============================================================"
echo "  Im Browser öffnen:  $ADDRESS"
[ -z "$CODE" ] || echo "  Einrichtungscode:   $CODE"
if [ "$WITH_PROXY" = "1" ]; then LINK="http://$IP"; else LINK="http://$IP:3000"; fi
[ -z "$CODE" ] || echo "  Fertiger Link mit Einrichtungscode:  $LINK/#setup-code=$CODE"
echo "  Zuerst fragt Layerholm den Code ab, dann legst du dein Konto an."
echo "  Später nachlesen:   pct exec $CTID -- cat /var/lib/layerholm/setup-code.txt"
echo "  ============================================================"
