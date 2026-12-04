#!/usr/bin/env bash
set -euo pipefail

REPO="Ahmedz182/PDF-Flip-Book"
BASE_URL="https://github.com/${REPO}/releases/latest/download"
ARCH="$(uname -m)"

if [ "$(uname -s)" != "Linux" ]; then
  echo "This installer is for Linux only." >&2
  exit 1
fi

if [ "$ARCH" != "x86_64" ] && [ "$ARCH" != "amd64" ]; then
  echo "Prebuilt Linux binaries currently target x86_64 (detected: $ARCH)." >&2
  echo "You can build from source with: sudo apt install -y build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev && npm run linux:build" >&2
  exit 1
fi

if [ "${EUID:-$(id -u)}" -ne 0 ]; then
  echo "Please run with sudo:"
  echo "  curl -fsSL https://raw.githubusercontent.com/${REPO}/main/scripts/install-linux.sh | sudo bash"
  exit 1
fi

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

if command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
  echo "Detected Debian/Ubuntu — downloading PDF-Flip-Book-linux-x86_64.deb..."
  curl -fL --retry 3 "${BASE_URL}/PDF-Flip-Book-linux-x86_64.deb" -o "${TMP_DIR}/pdf-flip-book.deb"
  apt-get update -qq
  apt-get install -y "${TMP_DIR}/pdf-flip-book.deb"
  echo ""
  echo "PDF Flip Book installed! Launch with: pdf-flip-book"
  exit 0
fi

echo "Installing portable PDF Flip Book package into /usr/local..."
curl -fL --retry 3 "${BASE_URL}/PDF-Flip-Book-linux-x86_64.tar.gz" -o "${TMP_DIR}/pdf-flip-book.tar.gz"
tar -xzf "${TMP_DIR}/pdf-flip-book.tar.gz" -C "${TMP_DIR}"
EXTRACTED_DIR="$(find "${TMP_DIR}" -maxdepth 1 -type d -name 'PDF-Flip-Book-*' | head -n 1)"
if [ -z "$EXTRACTED_DIR" ]; then
  echo "Failed to locate extracted PDF-Flip-Book directory." >&2
  exit 1
fi

PREFIX="/usr/local" bash "${EXTRACTED_DIR}/install.sh"

if command -v dnf >/dev/null 2>&1; then
  dnf install -y gtk3 webkit2gtk4.1 >/dev/null 2>&1 || true
elif command -v pacman >/dev/null 2>&1; then
  pacman -Sy --noconfirm --needed gtk3 webkit2gtk-4.1 >/dev/null 2>&1 || true
elif command -v zypper >/dev/null 2>&1; then
  zypper install -y libgtk-3-0 libwebkit2gtk-4_1-0 >/dev/null 2>&1 || true
fi

echo ""
echo "PDF Flip Book installed at /usr/local/bin/pdf-flip-book! Launch with: pdf-flip-book"
