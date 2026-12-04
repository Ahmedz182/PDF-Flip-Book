import { createPdfFlipbook, type ViewerConfig } from '../../src';

const workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).href;

const params = new URLSearchParams(window.location.search);
const startPdfOnly = params.get('pdfOnly') === 'true';

const viewer = createPdfFlipbook('#viewer-container', {
  source: './sample.pdf',
  workerSrc,
  mode: 'auto',
  rememberPage: 'hash',
  showCover: true,
  pdfOnly: startPdfOnly,
  book: {
    enabled: true,
    coverColor: '#141518',
    coverAccentColor: '#090a0c',
    pageStackEdges: true,
    dropShadow: true,
    spineShadow: 0.36,
    closeAtEnds: true,
    closedBackCover: 'auto',
    coverMode: 'generated',
    coverPreset: 'classic-cloth',
  },
  curl: {
    enabled: true,
    duration: 620,
    backsideMode: 'next-page',
    cornerHint: true,
  },
  pageDarkMode: {
    enabled: params.get('dark') === 'true' ? true : 'auto',
    style: 'smart',
  },
  annotations: {
    enabled: true,
    editable: false,
    showToolbar: true,
    persistKey: 'upv-demo-annotations',
  },
  controls: {
    toolbar: 'bottom',
  },
  zoom: {
    min: 0.5,
    max: 5,
    step: 0.25,
    wheelZoom: true,
  },
  theme: params.get('dark') === 'true' ? 'dark' : 'light',
});

// Controls wiring
const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;

const topZone = $<HTMLDivElement>('demo-top-zone');
const titlePill = $<HTMLDivElement>('demo-title-pill');
const pillTitleEl = $<HTMLSpanElement>('demo-pill-title');
const demoHeader = document.querySelector<HTMLElement>('.demo-header');
const docTitleEl = $<HTMLHeadingElement>('demo-doc-title');
const docMetaEl = $<HTMLSpanElement>('demo-doc-meta');
const headerSearchBtn = $<HTMLButtonElement>('header-search-btn');
const headerThemeBtn = $<HTMLButtonElement>('header-theme-btn');
const headerThemeLabel = $<HTMLSpanElement>('header-theme-label');
const toggleConfigBtn = $<HTMLButtonElement>('toggle-config-btn');
const cfgCloseBtn = $<HTMLButtonElement>('cfg-close-btn');
const cfgResetBtn = $<HTMLButtonElement>('cfg-reset-btn');
const cfgCopyBtn = $<HTMLButtonElement>('cfg-copy-btn');
const configDrawer = $<HTMLElement>('config-drawer');
const fileInput = $<HTMLInputElement>('pdf-file-input');

const bookEnabled = $<HTMLInputElement>('cfg-book-enabled');
const pageStacks = $<HTMLInputElement>('cfg-page-stacks');
const dropShadow = $<HTMLInputElement>('cfg-drop-shadow');
const coverModeSelect = $<HTMLSelectElement>('cfg-cover-mode');
const coverPresetSelect = $<HTMLSelectElement>('cfg-cover-preset');
const coverTitleInput = $<HTMLInputElement>('cfg-cover-title');
const backCoverTitleInput = $<HTMLInputElement>('cfg-back-cover-title');
const btnFrontCover = $<HTMLButtonElement>('btn-front-cover');
const btnBackCover = $<HTMLButtonElement>('btn-back-cover');
const coverColor = $<HTMLInputElement>('cfg-cover-color');
const spineShadow = $<HTMLInputElement>('cfg-spine-shadow');
const outSpine = $<HTMLOutputElement>('out-spine');

const curlEnabled = $<HTMLInputElement>('cfg-curl-enabled');
const cornerHint = $<HTMLInputElement>('cfg-corner-hint');
const backside = $<HTMLSelectElement>('cfg-backside');
const duration = $<HTMLInputElement>('cfg-duration');
const outDuration = $<HTMLOutputElement>('out-duration');
const zoomRange = $<HTMLInputElement>('cfg-zoom');
const outZoom = $<HTMLOutputElement>('out-zoom');

const modeSelect = $<HTMLSelectElement>('cfg-mode');
const themeSelect = $<HTMLSelectElement>('cfg-theme');
const pageDarkSelect = $<HTMLSelectElement>('cfg-page-dark');
const pageDarkStyleSelect = $<HTMLSelectElement>('cfg-page-dark-style');
const toolbarSelect = $<HTMLSelectElement>('cfg-toolbar');
const showCover = $<HTMLInputElement>('cfg-show-cover');
const editModeCheck = $<HTMLInputElement>('cfg-edit-mode');
const pdfOnlyCheck = $<HTMLInputElement>('cfg-pdf-only');
const rtl = $<HTMLInputElement>('cfg-rtl');
const copyrightEnd = $<HTMLInputElement>('cfg-copyright-end');
const copyrightPages = $<HTMLInputElement>('cfg-copyright-pages');
const copyrightText = $<HTMLInputElement>('cfg-copyright-text');
const copyrightPos = $<HTMLSelectElement>('cfg-copyright-pos');
const cfgJsonPre = $<HTMLPreElement>('cfg-json');

if (startPdfOnly) {
  pdfOnlyCheck.checked = true;
  if (topZone) topZone.style.display = 'none';
  configDrawer.classList.add('is-hidden');
}

let topIdleTimer: number | null = null;
let dockPinnedByHover = false;

function scheduleTitleAutoHide(): void {
  if (topIdleTimer !== null) {
    window.clearTimeout(topIdleTimer);
  }
  topZone.classList.remove('is-idle');
  topIdleTimer = window.setTimeout(() => {
    if (!dockPinnedByHover) {
      topZone.classList.add('is-idle');
    }
  }, 2400);
}

function setDockOpen(open: boolean): void {
  topZone.classList.toggle('is-open', open);
  if (open) {
    topZone.classList.remove('is-idle');
    if (topIdleTimer !== null) window.clearTimeout(topIdleTimer);
  } else {
    scheduleTitleAutoHide();
  }
}

titlePill.addEventListener('click', () => {
  dockPinnedByHover = true;
  setDockOpen(true);
});
titlePill.addEventListener('mouseenter', () => {
  dockPinnedByHover = true;
  setDockOpen(true);
});
demoHeader?.addEventListener('mouseenter', () => {
  dockPinnedByHover = true;
  setDockOpen(true);
});
demoHeader?.addEventListener('mouseleave', () => {
  dockPinnedByHover = false;
  setDockOpen(false);
});
window.addEventListener('mousemove', (e) => {
  if (startPdfOnly) return;
  const inSidebar = !configDrawer.classList.contains('is-hidden') &&
    e.clientX >= window.innerWidth - configDrawer.offsetWidth;
  if (e.clientY <= 48 && !inSidebar) {
    dockPinnedByHover = true;
    setDockOpen(true);
  } else if (dockPinnedByHover && e.clientY > 72) {
    dockPinnedByHover = false;
    setDockOpen(false);
  } else if (!dockPinnedByHover) {
    scheduleTitleAutoHide();
  }
});
scheduleTitleAutoHide();

function syncOuterThemeUi(): void {
  const val = themeSelect.value;
  let resolved: 'light' | 'dark' | 'yellow' = 'light';
  if (val === 'yellow') {
    resolved = 'yellow';
  } else if (
    val === 'dark' ||
    (val === 'auto' &&
      window.matchMedia?.('(prefers-color-scheme: dark)').matches)
  ) {
    resolved = 'dark';
  }
  document.body.dataset.theme = resolved;
  headerThemeLabel.textContent =
    resolved === 'light' ? 'Yellow' : resolved === 'yellow' ? 'Dark' : 'Light';
}

function syncViewerConfig(): void {
  outSpine.textContent = spineShadow.value;
  outDuration.textContent = `${duration.value}ms`;
  syncOuterThemeUi();

  document.querySelectorAll<HTMLButtonElement>('.swatches button').forEach((btn) => {
    btn.classList.toggle(
      'is-selected',
      btn.dataset.color?.toLowerCase() === coverColor.value.toLowerCase(),
    );
  });

  const pageDarkVal = pageDarkSelect.value;
  const pageDarkEnabled: boolean | 'auto' =
    pageDarkVal === 'auto' ? 'auto' : pageDarkVal === 'true';

  const nextConfig: ViewerConfig = {
    mode: modeSelect.value as ViewerConfig['mode'],
    theme: themeSelect.value as ViewerConfig['theme'],
    pageDarkMode: {
      enabled: pageDarkEnabled,
      style: pageDarkStyleSelect.value as 'smart' | 'invert' | 'sepia-dark',
    },
    pdfOnly: pdfOnlyCheck.checked,
    showCover: showCover.checked,
    rtl: rtl.checked,
    book: {
      enabled: bookEnabled.checked,
      coverColor: coverColor.value,
      coverAccentColor: coverColor.value,
      pageStackEdges: pageStacks.checked,
      dropShadow: dropShadow.checked,
      spineShadow: Number(spineShadow.value),
      closeAtEnds: true,
      closedBackCover: 'auto',
      coverMode: coverModeSelect.value as NonNullable<ViewerConfig['book']>['coverMode'],
      coverPreset: coverPresetSelect.value as NonNullable<ViewerConfig['book']>['coverPreset'],
      coverTitle: coverTitleInput.value.trim() || undefined,
      backCoverTitle: backCoverTitleInput.value.trim() || undefined,
    },
    curl: {
      enabled: curlEnabled.checked,
      cornerHint: cornerHint.checked,
      backsideMode: backside.value as NonNullable<ViewerConfig['curl']>['backsideMode'],
      duration: Number(duration.value),
    },
    annotations: {
      enabled: true,
      editable: editModeCheck.checked,
      showToolbar: true,
    },
    copyright: {
      enabled: copyrightEnd.checked || copyrightPages.checked,
      showAtEnd: copyrightEnd.checked,
      showOnPages: copyrightPages.checked,
      text: copyrightText.value,
      position: copyrightPos.value as 'bottom-left' | 'bottom-center' | 'bottom-right',
    },
    controls: {
      toolbar: toolbarSelect.value as NonNullable<ViewerConfig['controls']>['toolbar'],
    },
  };

  viewer.updateConfig(nextConfig);
  cfgJsonPre.textContent = JSON.stringify(nextConfig, null, 2);
}

viewer.on('ready', ({ totalPages, title }) => {
  const cleanTitle = title || 'PDF Flip Book';
  pillTitleEl.textContent = cleanTitle;
  docTitleEl.textContent = cleanTitle;
  docMetaEl.textContent = `${totalPages} Pages`;
  scheduleTitleAutoHide();
});

viewer.on('editModeChange', ({ editable }) => {
  editModeCheck.checked = editable;
});

function syncZoomUi(zoom: number): void {
  const pct = Math.round(zoom * 100);
  outZoom.textContent = `${pct}%`;
  zoomRange.value = String(zoom);
  document.querySelectorAll<HTMLButtonElement>('.cfg-zoom-preset').forEach((btn) => {
    const val = Number(btn.dataset.zoom);
    btn.classList.toggle('is-active', Math.abs(val - zoom) < 0.03);
  });
}

viewer.on('zoomChange', ({ zoom }) => {
  syncZoomUi(zoom);
});

zoomRange.addEventListener('input', () => {
  viewer.setZoom(Number(zoomRange.value));
});

document.querySelectorAll<HTMLButtonElement>('.cfg-zoom-preset').forEach((btn) => {
  btn.addEventListener('click', () => {
    const z = Number(btn.dataset.zoom);
    if (!Number.isNaN(z)) viewer.setZoom(z);
  });
});

headerSearchBtn.addEventListener('click', () => {
  viewer.toggleSearch();
});

headerThemeBtn.addEventListener('click', () => {
  const curr = document.body.dataset.theme;
  themeSelect.value =
    curr === 'light' ? 'yellow' : curr === 'yellow' ? 'dark' : 'light';
  syncViewerConfig();
});

toggleConfigBtn.addEventListener('click', () => {
  const hidden = configDrawer.classList.toggle('is-hidden');
  toggleConfigBtn.setAttribute('aria-expanded', String(!hidden));
});

cfgCloseBtn.addEventListener('click', () => {
  configDrawer.classList.add('is-hidden');
  toggleConfigBtn.setAttribute('aria-expanded', 'false');
});

cfgResetBtn.addEventListener('click', () => {
  bookEnabled.checked = true;
  pageStacks.checked = true;
  dropShadow.checked = true;
  coverModeSelect.value = 'generated';
  coverPresetSelect.value = 'classic-cloth';
  coverTitleInput.value = '';
  backCoverTitleInput.value = '';
  coverColor.value = '#141518';
  spineShadow.value = '0.36';
  curlEnabled.checked = true;
  cornerHint.checked = true;
  backside.value = 'next-page';
  duration.value = '620';
  modeSelect.value = 'auto';
  themeSelect.value = 'light';
  pageDarkSelect.value = 'auto';
  pageDarkStyleSelect.value = 'smart';
  toolbarSelect.value = 'bottom';
  showCover.checked = true;
  editModeCheck.checked = false;
  pdfOnlyCheck.checked = false;
  rtl.checked = false;
  copyrightEnd.checked = true;
  copyrightPages.checked = false;
  copyrightText.value = '© 2026 Ahmed Fayyaz · iamahmedfayyaz@gmail.com';
  copyrightPos.value = 'bottom-right';
  viewer.setZoom(1);
  syncZoomUi(1);
  syncViewerConfig();
});

cfgCopyBtn.addEventListener('click', () => {
  if (!cfgJsonPre.textContent) return;
  void navigator.clipboard?.writeText(cfgJsonPre.textContent);
  const prev = cfgCopyBtn.textContent;
  cfgCopyBtn.textContent = 'Copied!';
  setTimeout(() => {
    cfgCopyBtn.textContent = prev || 'Copy';
  }, 1400);
});

document.querySelectorAll<HTMLButtonElement>('.inspector-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    const target = tab.dataset.tab;
    document.querySelectorAll<HTMLButtonElement>('.inspector-tab').forEach((t) => {
      const active = t === tab;
      t.classList.toggle('is-active', active);
      t.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll<HTMLElement>('.inspector-panel').forEach((panel) => {
      panel.classList.toggle('is-active', panel.dataset.panel === target);
    });
  });
});

fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) {
    void viewer.load(file);
  }
});

document.querySelectorAll<HTMLButtonElement>('.swatches button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const color = btn.dataset.color;
    if (color) {
      coverColor.value = color;
      syncViewerConfig();
    }
  });
});

btnFrontCover.addEventListener('click', () => void viewer.goToCover('front'));
btnBackCover.addEventListener('click', () => void viewer.goToCover('back'));

for (const el of [
  bookEnabled,
  pageStacks,
  dropShadow,
  coverModeSelect,
  coverPresetSelect,
  coverTitleInput,
  backCoverTitleInput,
  coverColor,
  spineShadow,
  curlEnabled,
  cornerHint,
  backside,
  duration,
  modeSelect,
  themeSelect,
  pageDarkSelect,
  pageDarkStyleSelect,
  toolbarSelect,
  showCover,
  editModeCheck,
  pdfOnlyCheck,
  rtl,
  copyrightEnd,
  copyrightPages,
  copyrightText,
  copyrightPos,
]) {
  el.addEventListener('input', syncViewerConfig);
  el.addEventListener('change', syncViewerConfig);
}

syncViewerConfig();

// Native desktop (macOS WKWebView & Linux WebKit2GTK) integration bridge
declare global {
  interface Window {
    __desktopApp?: boolean;
    __macFlipbook?: typeof viewer;
    __openMacPdf?: (url: string) => void;
    __openDesktopPdf?: (url: string) => void;
    webkit?: {
      messageHandlers?: {
        macApp?: {
          postMessage: (msg: Record<string, unknown>) => void;
        };
      };
    };
  }
}

window.__macFlipbook = viewer;
const openPdfFromDesktop = (url: string) => {
  void viewer.load(url);
};
window.__openMacPdf = openPdfFromDesktop;
window.__openDesktopPdf = openPdfFromDesktop;

// Support dragging & dropping a PDF directly onto the window
window.addEventListener('dragover', (e) => {
  e.preventDefault();
});
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer?.files?.[0];
  if (file && (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) {
    void viewer.load(file);
  }
});

// When inside a native desktop app, collapse the Config drawer for a clean reader look
if (window.__desktopApp || window.webkit?.messageHandlers?.macApp) {
  configDrawer.classList.add('is-hidden');
  toggleConfigBtn.setAttribute('aria-expanded', 'false');
}
