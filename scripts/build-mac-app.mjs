import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { generateMacIconPng } from './generate-mac-icon.mjs';

const ROOT = process.cwd();
const OUT_ROOT = path.join(ROOT, 'dist-mac');
const APP_NAME = 'PDF Flip Book';
const APP_BUNDLE = path.join(OUT_ROOT, `${APP_NAME}.app`);
const CONTENTS_DIR = path.join(APP_BUNDLE, 'Contents');
const MACOS_DIR = path.join(CONTENTS_DIR, 'MacOS');
const RESOURCES_DIR = path.join(CONTENTS_DIR, 'Resources');
const WEB_DIR = path.join(RESOURCES_DIR, 'web');
const DMG_STAGING = path.join(OUT_ROOT, 'dmg-staging');
const DMG_PATH = path.join(OUT_ROOT, 'PDF-Flip-Book-macOS.dmg');

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, ...opts });
}

function buildWebBundle() {
  const viteBin = path.join(ROOT, 'node_modules/.bin/vite');
  run(viteBin, ['build', 'example', '--outDir', WEB_DIR, '--emptyOutDir']);
}

function buildIcns() {
  const iconsetDir = path.join(OUT_ROOT, 'AppIcon.iconset');
  const basePng = path.join(OUT_ROOT, 'icon-1024.png');
  fs.rmSync(iconsetDir, { recursive: true, force: true });
  fs.mkdirSync(iconsetDir, { recursive: true });

  generateMacIconPng(basePng, 1024);

  const sizes = [
    ['icon_16x16.png', 16],
    ['icon_16x16@2x.png', 32],
    ['icon_32x32.png', 32],
    ['icon_32x32@2x.png', 64],
    ['icon_128x128.png', 128],
    ['icon_128x128@2x.png', 256],
    ['icon_256x256.png', 256],
    ['icon_256x256@2x.png', 512],
    ['icon_512x512.png', 512],
    ['icon_512x512@2x.png', 1024],
  ];

  for (const [name, px] of sizes) {
    execFileSync(
      'sips',
      ['-z', String(px), String(px), basePng, '--out', path.join(iconsetDir, name)],
      { stdio: 'ignore' },
    );
  }

  run('iconutil', [
    '-c',
    'icns',
    iconsetDir,
    '-o',
    path.join(RESOURCES_DIR, 'AppIcon.icns'),
  ]);

  fs.rmSync(iconsetDir, { recursive: true, force: true });
  fs.rmSync(basePng, { force: true });
}

function compileSwiftBinary() {
  const swiftSrc = path.join(ROOT, 'mac/App.swift');
  const outBin = path.join(MACOS_DIR, 'PDFFlipBook');
  const armBin = path.join(OUT_ROOT, 'PDFFlipBook-arm64');
  const x64Bin = path.join(OUT_ROOT, 'PDFFlipBook-x86_64');
  const commonFlags = [
    '-O',
    '-framework',
    'Cocoa',
    '-framework',
    'WebKit',
    '-framework',
    'UniformTypeIdentifiers',
    swiftSrc,
  ];

  try {
    run('swiftc', ['-target', 'arm64-apple-macosx13.0', ...commonFlags, '-o', armBin]);
    run('swiftc', ['-target', 'x86_64-apple-macosx13.0', ...commonFlags, '-o', x64Bin]);
    run('lipo', ['-create', armBin, x64Bin, '-output', outBin]);
    fs.rmSync(armBin, { force: true });
    fs.rmSync(x64Bin, { force: true });
  } catch (err) {
    console.warn('Universal binary build failed, falling back to host architecture:', err.message);
    fs.rmSync(armBin, { force: true });
    fs.rmSync(x64Bin, { force: true });
    run('swiftc', [...commonFlags, '-o', outBin]);
  }
}

function assembleBundleAndDmg() {
  fs.copyFileSync(
    path.join(ROOT, 'mac/Info.plist'),
    path.join(CONTENTS_DIR, 'Info.plist'),
  );

  // Ad-hoc sign so macOS allows launching locally without notarization warnings
  run('codesign', ['--force', '--deep', '--sign', '-', APP_BUNDLE]);

  // Build compressed .dmg installer with Applications shortcut & first-launch note
  fs.rmSync(DMG_STAGING, { recursive: true, force: true });
  fs.mkdirSync(DMG_STAGING, { recursive: true });
  fs.cpSync(APP_BUNDLE, path.join(DMG_STAGING, `${APP_NAME}.app`), { recursive: true });
  fs.symlinkSync('/Applications', path.join(DMG_STAGING, 'Applications'));
  fs.writeFileSync(
    path.join(DMG_STAGING, 'How to Open (macOS).txt'),
    [
      'PDF Flip Book — macOS Installation',
      '===================================',
      '',
      '1. Drag "PDF Flip Book.app" into "Applications".',
      '2. Because this open-source app is not signed with a paid Apple Developer ID,',
      '   macOS Gatekeeper may show ""PDF Flip Book" Not Opened" on first launch.',
      '',
      'To open it (one-time step):',
      '  Option A: Open System Settings -> Privacy & Security -> scroll down -> click "Open Anyway".',
      '  Option B: Run in Terminal:',
      '    xattr -cr "/Applications/PDF Flip Book.app"',
      '',
    ].join('\n'),
  );

  fs.rmSync(DMG_PATH, { force: true });
  run('hdiutil', [
    'create',
    '-volname',
    APP_NAME,
    '-srcfolder',
    DMG_STAGING,
    '-ov',
    '-format',
    'UDZO',
    DMG_PATH,
  ]);
  fs.rmSync(DMG_STAGING, { recursive: true, force: true });
}

function main() {
  fs.rmSync(OUT_ROOT, { recursive: true, force: true });
  fs.mkdirSync(MACOS_DIR, { recursive: true });
  fs.mkdirSync(RESOURCES_DIR, { recursive: true });

  buildWebBundle();
  buildIcns();
  compileSwiftBinary();
  assembleBundleAndDmg();

  console.log('\nBuilt macOS app bundle:', APP_BUNDLE);
  console.log('Built macOS installer DMG:', DMG_PATH);
}

main();
