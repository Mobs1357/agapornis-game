#!/usr/bin/env bash
# Copia o jogo web para os assets do app Android. Rode antes de `gradle assembleDebug`.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
DEST="$ROOT/android/app/src/main/assets/www"
rm -rf "$DEST"; mkdir -p "$DEST"
cp -r "$ROOT/index.html" "$ROOT/style.css" "$ROOT/manifest.webmanifest" "$ROOT/icons" "$ROOT/src" "$DEST/"
echo "Web copiado para $DEST"
