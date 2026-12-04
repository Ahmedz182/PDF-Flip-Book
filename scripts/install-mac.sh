#!/usr/bin/env bash
set -euo pipefail

REPO="Ahmedz182/PDF-Flip-Book"
DMG_URL="https://github.com/${REPO}/releases/latest/download/PDF-Flip-Book-macOS.dmg"
APP_NAME="PDF Flip Book.app"
DEST_APP="/Applications/${APP_NAME}"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "This installer is for macOS only." >&2
  exit 1
fi

TMP_DIR="$(mktemp -d)"
MOUNT_POINT="${TMP_DIR}/mnt"
DMG_FILE="${TMP_DIR}/PDF-Flip-Book-macOS.dmg"
mkdir -p "$MOUNT_POINT"

cleanup() {
  hdiutil detach "$MOUNT_POINT" -quiet >/dev/null 2>&1 || true
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

echo "Downloading latest PDF Flip Book for macOS..."
curl -fL --retry 3 "$DMG_URL" -o "$DMG_FILE"

echo "Mounting installer image..."
hdiutil attach "$DMG_FILE" -mountpoint "$MOUNT_POINT" -nobrowse -quiet

if [ ! -d "${MOUNT_POINT}/${APP_NAME}" ]; then
  echo "Could not find ${APP_NAME} inside DMG." >&2
  exit 1
fi

echo "Installing to ${DEST_APP}..."
rm -rf "$DEST_APP"
ditto "${MOUNT_POINT}/${APP_NAME}" "$DEST_APP"
xattr -cr "$DEST_APP" >/dev/null 2>&1 || true

echo ""
echo "PDF Flip Book installed at ${DEST_APP}! Launch via Spotlight or: open -a \"PDF Flip Book\""
