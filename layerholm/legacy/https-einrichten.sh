#!/usr/bin/env bash
# Old name of https-setup.sh (still valid for now): records the use for More > Status and calls the new script.
OLD_NAME="$(basename "$0")"
echo "Hinweis: $OLD_NAME heißt jetzt https-setup.sh (der alte Name gilt vorerst weiter)."
TARGET="${DATA_DIR:-/var/lib/layerholm}"
if [ -d "$TARGET" ]; then
  printf '%s\t%s\t%s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$OLD_NAME" https-setup.sh >> "$TARGET/legacy-names.tsv" 2>/dev/null || true
fi
exec bash "$(dirname "$0")/../https-setup.sh" "$@"
