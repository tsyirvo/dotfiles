#!/usr/bin/env bash
set -euo pipefail
# Copy the live Hex settings into the chezmoi data, so the app's current config becomes the source.
# transcription_recents and typing_wpm are usage state that Hex rewrites, not preferences.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
live="$HOME/Library/Application Support/hex/settings.json"
data="$root/home/.chezmoidata/hex.json"
tmp="$(mktemp)"
jq -S '{hex: {settings: del(.transcription_recents, .typing_wpm)}}' "$live" >"$tmp"
mv "$tmp" "$data"
echo "Updated ${data#"$root"/}. Review it with: git diff home/.chezmoidata/hex.json"
