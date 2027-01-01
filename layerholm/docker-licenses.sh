#!/bin/sh
# Writes, when the image is built, the list of all packages installed with apk with version, license and source package (Markdown to standard output).
# The Dockerfile calls the script once after "apk add" and puts the result into /usr/share/doc/layerholm/THIRD-PARTY-IMAGE.md.
# The source is the package database of apk (/lib/apk/db/installed): P name, V version, L license, o origin package, c commit in aports, U web page.
# Stops with an error when the number of lines does not match "apk list --installed" (then a package would be missing from the list).
set -eu

DB="${APK_DB:-/lib/apk/db/installed}"
RELEASE="$(cat "${ALPINE_RELEASE_FILE:-/etc/alpine-release}")"
# aports tag of the Alpine release: 3.25.0 -> v3.25.0 (tag in the aports repository), branch 3.25-stable
BRANCH="$(echo "$RELEASE" | cut -d. -f1,2)-stable"
APORTS="https://gitlab.alpinelinux.org/alpine/aports"
ISSUES="https://github.com/layerholm/layerholm/issues"

TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

# 1. Read the packages from the database: name|version|license|origin|commit
awk -v RS= -F'\n' '
  { n=""; v=""; l=""; o=""; c="";
    for (i = 1; i <= NF; i++) {
      k = substr($i, 1, 2); s = substr($i, 3);
      if (k == "P:") n = s; else if (k == "V:") v = s; else if (k == "L:") l = s; else if (k == "o:") o = s; else if (k == "c:") c = s;
    }
    if (n != "") print n "|" v "|" (l == "" ? "keine Angabe" : l) "|" (o == "" ? n : o) "|" c
  }' "$DB" | sort -t'|' -k1,1 > "$TMP"

COUNT="$(wc -l < "$TMP" | tr -d ' ')"
LISTED="$(apk list --installed 2>/dev/null | grep -c . || true)"
if [ "${SKIP_COUNT_CHECK:-0}" != 1 ] && [ "$COUNT" != "$LISTED" ]; then
  echo "Fehler: $COUNT Pakete in der Datenbank, aber $LISTED in 'apk list --installed'" >&2
  exit 1
fi

# 2. Repository (main or community) per package from "apk policy". If the installed version is no longer in the package source (a base image is
# sometimes older than the source), the repository where the package is otherwise listed counts: the folders main and community never hold the same package.
repo_of() {
  apk policy "$1" 2>/dev/null | awk -v v="$2" '
    $0 == "  " v ":" { on = 1; next }
    /^  [^ ]/ { on = 0 }
    /^    https?:/ { n = split($1, a, "/"); if (on) { print a[n]; found = 1; exit } if (first == "") first = a[n] }
    END { if (!found && first != "") print first }'
}

cat <<EOF
# Pakete im Docker-Abbild (Alpine Linux $RELEASE)

Diese Datei entsteht beim Bau des Abbilds aus der Paketdatenbank von apk. Sie nennt jedes mit \`apk\` installierte Paket mit Version, Lizenz und Quellpaket.
Der Layerholm-Code selbst steht unter der AGPL-3.0 (\`/app/LICENSE\`, Zusatzbedingungen in \`/app/NOTICE\`). Quellcode: https://github.com/layerholm/layerholm. Die Pakete unten gehören ihren Autoren und stehen unter den jeweils genannten Lizenzen.
Die vollständige Tabelle der Fremdteile von Layerholm steht in \`LICENSES.md\` im Projekt (\`docs/legal/\`). Das hier ist eine Auskunft, keine Rechtsberatung.

## Volltexte der Lizenzen

Die Texte von GPL 2.0, GPL 3.0, LGPL 2.1 und LGPL 3.0 liegen im Abbild unter \`/usr/share/doc/layerholm/licenses/\`.

## Quelltext und schriftliches Angebot

Das Abbild enthält Pakete unter GPL, LGPL und ähnlichen Lizenzen, zum Beispiel clamav, samba-client, ffmpeg, wget und BusyBox.
Den Quelltext findest du bei Alpine Linux im Repository aports (Alpine-Fassung $RELEASE):

- Tag der Fassung: $APORTS/-/tags (Tag v$RELEASE, Zweig $BRANCH)
- Das Rezept eines Pakets (APKBUILD) liegt in aports unter \`main/<Ursprungspaket>\` oder \`community/<Ursprungspaket>\`. Die Spalte „Quelle“ unten gibt den Ordner zum Commit an, aus dem das Paket gebaut wurde. Das Rezept nennt die Adresse des Original-Quelltexts.

**Schriftliches Angebot:** Layerholm liefert den vollständigen Quelltext aller Pakete dieser Liste, die ihn nach ihrer Lizenz verlangen, auf Anfrage und zum Selbstkostenpreis des Datenträgers.
Schreibe dazu ein Issue unter $ISSUES. Nenne darin Paketname und Version aus der Tabelle. Das Angebot gilt für jeden Dritten, auch wenn er das Abbild nicht selbst bezogen hat, mindestens drei Jahre ab der letzten Weitergabe dieses Abbilds.
Nimm gern zuerst die Alpine-Quellen oben, sie sind für jede Fassung dauerhaft abrufbar.

## Nicht per apk installiert (aus dem Basisabbild node:24-alpine)

| Teil | Lizenz | Hinweis |
|---|---|---|
| Node.js (\`/usr/local/bin/node\`) | MIT (mit Lizenzen enthaltener Bibliotheken) | gebaut vom Projekt docker-library/node, https://github.com/nodejs/node |
| npm, corepack (\`/usr/local/lib/node_modules\`) | Artistic-2.0 (npm), MIT (corepack) | gehört zu Node.js |
| Yarn 1 (\`/opt/yarn-*\`) | BSD-2-Clause | https://github.com/yarnpkg/yarn |

## Pakete unter GPL, LGPL oder AGPL

EOF

# 3. Sub list GPL/LGPL/AGPL (the names the offer is aimed at)
awk -F'|' 'tolower($3) ~ /gpl/ { printf "- %s %s (%s)\n", $1, $2, $3 }' "$TMP"

cat <<EOF

## Alle per apk installierten Pakete ($COUNT)

| Paket | Version | Lizenz | Quelle (aports) |
|---|---|---|---|
EOF

# 4. complete list
while IFS='|' read -r name version license origin commit; do
  repo="$(repo_of "$name" "$version")"
  [ -n "$repo" ] || repo='main oder community'
  if [ -n "$commit" ]; then ref="$commit"; else ref="v$RELEASE"; fi
  case "$repo" in
    main|community|testing) link="$APORTS/-/tree/$ref/$repo/$origin" ;;
    *) link="$APORTS/-/tree/$ref (Ordner main oder community, Paket $origin)" ;;
  esac
  printf '| %s | %s | %s | %s |\n' "$name" "$version" "$license" "$link"
done < "$TMP"
