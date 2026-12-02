import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { generateMacIconPng } from './generate-mac-icon.mjs';

const ROOT = process.cwd();
const OUT_ROOT = path.join(ROOT, 'dist-linux');
const STAGE_ROOT = path.join(OUT_ROOT, 'stage');
const USR_DIR = path.join(STAGE_ROOT, 'usr');
const BIN_DIR = path.join(USR_DIR, 'bin');
const SHARE_DIR = path.join(USR_DIR, 'share');
const WEB_DIR = path.join(SHARE_DIR, 'pdf-flip-book', 'web');
const APPS_DIR = path.join(SHARE_DIR, 'applications');
const ICON_256_DIR = path.join(SHARE_DIR, 'icons', 'hicolor', '256x256', 'apps');
const ICON_512_DIR = path.join(SHARE_DIR, 'icons', 'hicolor', '512x512', 'apps');

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const VERSION = String(pkg.version || '1.0.0');

const PREPARE_ONLY = process.argv.includes('--prepare-only');
const ARCH_MAP = {
  x64: { label: 'x86_64', deb: 'amd64', appimage: 'x86_64' },
  arm64: { label: 'arm64', deb: 'arm64', appimage: 'aarch64' },
};
const ARCH_INFO = ARCH_MAP[process.arch] ?? {
  label: process.arch,
  deb: process.arch,
  appimage: process.arch,
};

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
}

function capture(cmd, args) {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

function commandExists(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function buildWebBundle() {
  const viteBin = path.join(ROOT, 'node_modules/.bin/vite');
  run(viteBin, ['build', 'example', '--outDir', WEB_DIR, '--emptyOutDir']);
}

function buildIconsAndDesktop() {
  fs.mkdirSync(ICON_256_DIR, { recursive: true });
  fs.mkdirSync(ICON_512_DIR, { recursive: true });
  fs.mkdirSync(APPS_DIR, { recursive: true });

  generateMacIconPng(path.join(ICON_256_DIR, 'pdf-flip-book.png'), 256);
  generateMacIconPng(path.join(ICON_512_DIR, 'pdf-flip-book.png'), 512);
  fs.copyFileSync(
    path.join(ROOT, 'linux/pdf-flip-book.desktop'),
    path.join(APPS_DIR, 'pdf-flip-book.desktop'),
  );
}

function detectWebKitPkg() {
  for (const name of ['webkit2gtk-4.1', 'webkit2gtk-4.0']) {
    try {
      execFileSync('pkg-config', ['--exists', 'gtk+-3.0', name], { stdio: 'ignore' });
      return name;
    } catch {
      // Try next version
    }
  }
  throw new Error(
    'Missing GTK3/WebKit2GTK development headers. Install on Ubuntu/Debian:\n' +
      '  sudo apt-get install -y build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev',
  );
}

function compileBinary() {
  const webkitPkg = detectWebKitPkg();
  const cflags = capture('pkg-config', ['--cflags', 'gtk+-3.0', webkitPkg]).split(/\s+/).filter(Boolean);
  const libs = capture('pkg-config', ['--libs', 'gtk+-3.0', webkitPkg]).split(/\s+/).filter(Boolean);
  const outBin = path.join(BIN_DIR, 'pdf-flip-book');

  run('gcc', [
    '-O2',
    '-Wall',
    `-DAPP_VERSION="${VERSION}"`,
    path.join(ROOT, 'linux/main.c'),
    ...cflags,
    ...libs,
    '-o',
    outBin,
  ]);
  fs.chmodSync(outBin, 0o755);
  return { outBin, webkitPkg };
}

function buildDebPackage(webkitPkg) {
  if (!commandExists('dpkg-deb')) {
    console.warn('Skipping .deb creation (dpkg-deb not found).');
    return null;
  }

  const debRoot = path.join(OUT_ROOT, 'deb-pkg');
  const debianDir = path.join(debRoot, 'DEBIAN');
  fs.rmSync(debRoot, { recursive: true, force: true });
  fs.cpSync(STAGE_ROOT, debRoot, { recursive: true });
  fs.mkdirSync(debianDir, { recursive: true });

  const webkitDep =
    webkitPkg === 'webkit2gtk-4.1'
      ? 'libwebkit2gtk-4.1-0 | libwebkit2gtk-4.0-37'
      : 'libwebkit2gtk-4.0-37 | libwebkit2gtk-4.1-0';

  const control = [
    'Package: pdf-flip-book',
    `Version: ${VERSION}`,
    'Section: text',
    'Priority: optional',
    `Architecture: ${ARCH_INFO.deb}`,
    `Depends: libc6, libgtk-3-0, ${webkitDep}`,
    'Maintainer: Ahmed Fayyaz <iamahmedfayyaz@gmail.com>',
    'Homepage: https://github.com/Ahmedz182/PDF-Flip-Book',
    'Description: Realistic 3D page-curl PDF flipbook desktop viewer',
    ' Native GTK3 + WebKit2GTK PDF viewer featuring hardcover book framing,',
    ' 2D corner-curl physics, PDF Page Dark Mode, Edit & Annotate tools,',
    ' full-text search, and zoom up to 500%.',
    '',
  ].join('\n');

  fs.writeFileSync(path.join(debianDir, 'control'), control);

  const postinst = [
    '#!/bin/sh',
    'set -e',
    'if command -v update-desktop-database >/dev/null 2>&1; then',
    '  update-desktop-database -q /usr/share/applications || true',
    'fi',
    'if command -v gtk-update-icon-cache >/dev/null 2>&1; then',
    '  gtk-update-icon-cache -q -t -f /usr/share/icons/hicolor || true',
    'fi',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(debianDir, 'postinst'), postinst, { mode: 0o755 });
  fs.writeFileSync(path.join(debianDir, 'postrm'), postinst, { mode: 0o755 });

  const debOut = path.join(OUT_ROOT, `PDF-Flip-Book-linux-${ARCH_INFO.label}.deb`);
  fs.rmSync(debOut, { force: true });
  run('dpkg-deb', ['--build', '--root-owner-group', debRoot, debOut]);
  fs.rmSync(debRoot, { recursive: true, force: true });
  return debOut;
}

function buildPortableTarball() {
  const tarDirName = `PDF-Flip-Book-${VERSION}-linux-${ARCH_INFO.label}`;
  const tarRoot = path.join(OUT_ROOT, tarDirName);
  fs.rmSync(tarRoot, { recursive: true, force: true });
  fs.cpSync(USR_DIR, tarRoot, { recursive: true });

  const installSh = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'DIR="$(cd "$(dirname "$0")" && pwd)"',
    'PREFIX="${PREFIX:-$HOME/.local}"',
    'mkdir -p "$PREFIX/bin" "$PREFIX/share/pdf-flip-book" "$PREFIX/share/applications" "$PREFIX/share/icons/hicolor/256x256/apps" "$PREFIX/share/icons/hicolor/512x512/apps"',
    'install -m 755 "$DIR/bin/pdf-flip-book" "$PREFIX/bin/pdf-flip-book"',
    'rm -rf "$PREFIX/share/pdf-flip-book/web"',
    'cp -R "$DIR/share/pdf-flip-book/web" "$PREFIX/share/pdf-flip-book/web"',
    'install -m 644 "$DIR/share/icons/hicolor/256x256/apps/pdf-flip-book.png" "$PREFIX/share/icons/hicolor/256x256/apps/pdf-flip-book.png"',
    'install -m 644 "$DIR/share/icons/hicolor/512x512/apps/pdf-flip-book.png" "$PREFIX/share/icons/hicolor/512x512/apps/pdf-flip-book.png"',
    'sed "s|^Exec=.*|Exec=$PREFIX/bin/pdf-flip-book %f|" "$DIR/share/applications/pdf-flip-book.desktop" > "$PREFIX/share/applications/pdf-flip-book.desktop"',
    'command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$PREFIX/share/applications" || true',
    'echo "Installed PDF Flip Book to $PREFIX/bin/pdf-flip-book"',
    '',
  ].join('\n');

  const uninstallSh = [
    '#!/usr/bin/env bash',
    'set -euo pipefail',
    'PREFIX="${PREFIX:-$HOME/.local}"',
    'rm -f "$PREFIX/bin/pdf-flip-book" "$PREFIX/share/applications/pdf-flip-book.desktop"',
    'rm -f "$PREFIX/share/icons/hicolor/256x256/apps/pdf-flip-book.png" "$PREFIX/share/icons/hicolor/512x512/apps/pdf-flip-book.png"',
    'rm -rf "$PREFIX/share/pdf-flip-book"',
    'echo "Uninstalled PDF Flip Book from $PREFIX"',
    '',
  ].join('\n');

  fs.writeFileSync(path.join(tarRoot, 'install.sh'), installSh, { mode: 0o755 });
  fs.writeFileSync(path.join(tarRoot, 'uninstall.sh'), uninstallSh, { mode: 0o755 });

  const tarOut = path.join(OUT_ROOT, `PDF-Flip-Book-linux-${ARCH_INFO.label}.tar.gz`);
  fs.rmSync(tarOut, { force: true });
  run('tar', ['-czf', tarOut, '-C', OUT_ROOT, tarDirName]);
  fs.rmSync(tarRoot, { recursive: true, force: true });
  return tarOut;
}

function buildAppImage() {
  const tool = process.env.APPIMAGETOOL || (commandExists('appimagetool') ? 'appimagetool' : null);
  if (!tool) {
    return null;
  }

  const appDir = path.join(OUT_ROOT, 'PDF-Flip-Book.AppDir');
  fs.rmSync(appDir, { recursive: true, force: true });
  fs.cpSync(STAGE_ROOT, appDir, { recursive: true });

  fs.copyFileSync(
    path.join(APPS_DIR, 'pdf-flip-book.desktop'),
    path.join(appDir, 'pdf-flip-book.desktop'),
  );
  fs.copyFileSync(
    path.join(ICON_256_DIR, 'pdf-flip-book.png'),
    path.join(appDir, 'pdf-flip-book.png'),
  );
  fs.copyFileSync(
    path.join(ICON_256_DIR, 'pdf-flip-book.png'),
    path.join(appDir, '.DirIcon'),
  );

  const appRun = [
    '#!/bin/sh',
    'HERE="$(dirname "$(readlink -f "$0")")"',
    'export PDF_FLIP_BOOK_WEB_ROOT="$HERE/usr/share/pdf-flip-book/web"',
    'exec "$HERE/usr/bin/pdf-flip-book" "$@"',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(appDir, 'AppRun'), appRun, { mode: 0o755 });

  const appImageOut = path.join(OUT_ROOT, `PDF-Flip-Book-linux-${ARCH_INFO.label}.AppImage`);
  fs.rmSync(appImageOut, { force: true });
  run(tool, ['--appimage-extract-and-run', appDir, appImageOut], {
    env: { ...process.env, ARCH: ARCH_INFO.appimage },
  });
  fs.rmSync(appDir, { recursive: true, force: true });
  return appImageOut;
}

function main() {
  fs.rmSync(OUT_ROOT, { recursive: true, force: true });
  fs.mkdirSync(BIN_DIR, { recursive: true });
  fs.mkdirSync(WEB_DIR, { recursive: true });

  buildWebBundle();
  buildIconsAndDesktop();

  if (PREPARE_ONLY) {
    console.log('\nPrepared Linux web bundle & desktop assets at:', STAGE_ROOT);
    return;
  }

  if (process.platform !== 'linux') {
    throw new Error(
      `Linux native compilation requires a Linux host (current platform: ${process.platform}).\n` +
        'Run `npm run linux:build` on Linux, or pass `--prepare-only` to verify asset staging.',
    );
  }

  const { webkitPkg } = compileBinary();
  const debOut = buildDebPackage(webkitPkg);
  const tarOut = buildPortableTarball();
  const appImageOut = buildAppImage();

  console.log('\nBuilt Linux artifacts:');
  if (debOut) console.log(' - DEB package:', debOut);
  console.log(' - Portable tarball:', tarOut);
  if (appImageOut) console.log(' - AppImage:', appImageOut);
}

main();
