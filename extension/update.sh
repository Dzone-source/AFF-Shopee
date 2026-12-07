#!/bin/sh
# macOS / Linux: tải bản mới nhất và ghi đè vào chính thư mục này.
set -e
DEST="$(cd "$(dirname "$0")" && pwd)"
TMP="$(mktemp -d)"
curl -fsSL -o "$TMP/fca.zip" https://github.com/dzone-source/aff-shopee/archive/refs/heads/claude/kind-hypatia-mrt2cw.zip
unzip -q "$TMP/fca.zip" -d "$TMP"
cp -R "$TMP"/*/extension/. "$DEST"/
rm -rf "$TMP"
echo "Đã cập nhật tại $DEST. Vào chrome://extensions bấm ↻ ở plugin (hoặc 'Tải lại plugin' trong popup)."
