# PDF-Flip-Book

A universal, framework-agnostic, deeply configurable **PDF Flipbook & Annotation Library** (`universal-pdf-flipbook`) featuring realistic hardcover framing, closed front & back covers with auto-extracted PDF titles, spine-constrained 2D corner-curl physics, **PDF Page Dark Mode**, an interactive **Edit & Annotation Engine**, and a **chromeless PDF-Only embed mode**.

Works seamlessly in **Vanilla JS / TypeScript**, **Web Components** (`<universal-pdf-viewer>`), **React**, **Vue 3**, **Next.js**, **Svelte**, **Angular**, or plain HTML.

---

## Screenshots

### 1. Closed Titled Hardcover Front Cover (Auto PDF Metadata)
![Closed Front Cover](https://raw.githubusercontent.com/Ahmedz182/PDF-Flip-Book/main/docs/screenshots/01-front-cover.png)

### 2. Open 2-Page Book Spread
![Open Book Spread](https://raw.githubusercontent.com/Ahmedz182/PDF-Flip-Book/main/docs/screenshots/02-open-spread.png)

### 3. Warm Yellow Theme & Custom Zoom Menu (Up to 500%)
![Warm Yellow Theme and Zoom Menu](https://raw.githubusercontent.com/Ahmedz182/PDF-Flip-Book/main/docs/screenshots/03-page-curl.png)

### 4. PDF Page Dark Mode, Search & Annotations
![Dark Mode, Search and Annotations](https://raw.githubusercontent.com/Ahmedz182/PDF-Flip-Book/main/docs/screenshots/04-dark-mode-edit.png)

### 5. Closed Back Cover Colophon & Clickable Copyright
![Closed Back Cover](https://raw.githubusercontent.com/Ahmedz182/PDF-Flip-Book/main/docs/screenshots/05-back-cover.png)

---

## System Architecture

```mermaid
flowchart TD
    subgraph Integrations["Universal Integration Layer"]
        WC["Web Component &lt;universal-pdf-viewer&gt;"]
        React["React Adapter (PdfFlipbook / usePdfFlipbook)"]
        Vue["Vue 3 Adapter (PdfFlipbook)"]
        Vanilla["Vanilla JS / TS (createPdfFlipbook)"]
    end

    subgraph Controller["Core Controller"]
        Viewer["PdfFlipbookViewer (DOM, Toolbar, Pointer/Keyboard, ResizeObserver)"]
        Config["Config Merger & Validator (DEFAULT_CONFIG)"]
        Spread["Spread & Cover Mapper (closed-front / open / closed-back / single)"]
    end

    subgraph Engines["Rendering & Data Engines"]
        PDF["PdfDocumentEngine (pdfjs-dist, LRU Cache, Preloader, Text Rects)"]
        Covers["CoverCanvasCache (5 Presets + Custom Images + Auto PDF Title)"]
        Ann["AnnotationStore & Renderer (Highlight Text Snap, Pen, Notes, Undo/Redo)"]
        Links["CopyrightHitRegions (Segmented Canvas Text + URL/Mailto Hitboxes)"]
    end

    subgraph Graphics["60fps Canvas Graphics Pipeline"]
        Math["curl-math (Spine-Constrained Bisector & Reflection Matrix)"]
        Renderer["FlipbookRenderer (Hardcover, Page Stacks, Spine Shadow, Dark Filter, Curl Flap)"]
    end

    WC --> Viewer
    React --> Viewer
    Vue --> Viewer
    Vanilla --> Viewer

    Viewer --> Config
    Viewer --> Spread
    Viewer --> PDF
    Viewer --> Covers
    Viewer --> Ann
    Viewer --> Renderer

    Covers --> Links
    Renderer --> Links
    Renderer --> Math
    Renderer --> Ann
```

---

## Book Lifecycle & Page-Curl Flowchart

### Book Cover & Spread State Flow

```mermaid
stateDiagram-v2
    [*] --> ClosedFront : "showCover: true (coverMode: generated | image | first-page)"
    [*] --> OpenSpread : "showCover: false / coverMode: none"

    ClosedFront --> OpenSpread : "Next / Drag Right Cover Corner"
    OpenSpread --> ClosedFront : "Prev from Spread 1"
    OpenSpread --> OpenSpread : "Next / Prev Inner Spreads"
    OpenSpread --> ClosedBack : "Next from Final Spread"
    ClosedBack --> OpenSpread : "Prev / Drag Left Back Cover"
```

### Interactive Pointer & Corner-Curl Flow

```mermaid
flowchart LR
    Down["Pointer Down on Canvas"] --> CheckLink{"Hit Copyright Link?"}
    CheckLink -- Yes --> OpenLink["Open URL / mailto on Pointer Up"]
    CheckLink -- No --> CheckEdit{"Edit Mode Active?"}

    CheckEdit -- Yes --> EditTool["Run Tool: Highlight / Underline / Text / Note / Pen / Rect / Select / Eraser"]
    EditTool --> Store["Update AnnotationStore & Redraw"]

    CheckEdit -- No --> HitCorner{"Hit Flippable Side / Corner?"}
    HitCorner -- No --> CheckNote{"Hit Sticky Note Pin?"}
    CheckNote -- Yes --> Popover["Open Note Popover"]

    HitCorner -- Yes --> DragOrClick{"Pointer Moved > 5px?"}
    DragOrClick -- No --> AnimFlip["Programmatic Arc Curl Animation"]
    DragOrClick -- Yes --> LiveCurl["Compute Spine-Constrained Curl Geometry (60fps)"]
    LiveCurl --> Threshold{"Progress >= snapThreshold OR Fast Flick?"}
    Threshold -- Yes --> CommitFlip["Animate to 100% & Commit Spread"]
    Threshold -- No --> SpringBack["Spring Back to 0%"]
```

---

## Rendering & Annotation Sequence

```mermaid
sequenceDiagram
    participant App as Host App
    participant V as PdfFlipbookViewer
    participant P as PdfDocumentEngine
    participant C as CoverCanvasCache
    participant R as FlipbookRenderer

    App->>V: createPdfFlipbook(el, config)
    V->>P: load(source)
    P-->>V: totalPages, title, author, aspectRatio
    V->>C: getCoverEntry('front-cover', title, author)
    V->>P: renderPage(1..N neighbors at DPR)
    V->>R: render(layout, coverShiftRatio, spread, annotations)

    Note over App,R: When user highlights text in Edit Mode
    App->>V: drag highlight selection
    V->>P: getTextRects(pageNumber)
    P-->>V: normalized PDF text bounding boxes
    V->>V: snapSelectionToTextRects()
    V->>R: redraw page + curl-compatible annotation layer
```

---

## Direct Installation Into Any Project

Install the published package directly from **npm** ([`universal-pdf-flipbook`](https://www.npmjs.com/package/universal-pdf-flipbook)):

```bash
# npm
npm install universal-pdf-flipbook

# yarn
yarn add universal-pdf-flipbook

# pnpm
pnpm add universal-pdf-flipbook

# bun
bun add universal-pdf-flipbook
```

> `pdfjs-dist` is bundled as a runtime dependency. `react` (`>=17`) and `vue` (`>=3.2`) are optional peer dependencies — only install them if you import `universal-pdf-flipbook/react` or `universal-pdf-flipbook/vue`.

### Option A: Package Entrypoints (Bundlers: Vite, Webpack, Next.js, Nuxt, Angular, SvelteKit)

| Framework / Environment | Import Path |
| --- | --- |
| **Vanilla JS / TypeScript** | `import { createPdfFlipbook } from 'universal-pdf-flipbook'` |
| **Web Component (Any HTML / Framework)** | `import 'universal-pdf-flipbook/web-component'` |
| **React / Next.js (`'use client'`)** | `import { PdfFlipbook, usePdfFlipbook } from 'universal-pdf-flipbook/react'` |
| **Vue 3 / Nuxt** | `import { PdfFlipbook } from 'universal-pdf-flipbook/vue'` |

### Option B: Direct CDN Import (Zero Bundler / Plain HTML)

Drop directly into any HTML file without installing Node or a bundler:

```html
<div id="pdf-viewer" style="width: 100%; height: 680px;"></div>

<script type="module">
  import { createPdfFlipbook } from 'https://esm.sh/universal-pdf-flipbook';

  createPdfFlipbook('#pdf-viewer', {
    source: '/sample.pdf',
    book: { coverMode: 'generated', coverColor: '#2e7d32' },
  });
</script>
```

Or using the **Web Component** over CDN:

```html
<script type="module" src="https://esm.sh/universal-pdf-flipbook/web-component"></script>

<universal-pdf-viewer
  src="/sample.pdf"
  cover-mode="generated"
  cover-preset="classic-cloth"
  cover-color="#2e7d32"
  style="width: 100%; height: 680px;"
></universal-pdf-viewer>
```

### Option C: Install Directly From GitHub

```bash
npm install github:Ahmedz182/PDF-Flip-Book
```

---

## macOS Desktop App (`PDF Flip Book.app` / Homebrew / `.dmg`)

Install **PDF Flip Book** as a standalone native macOS PDF viewer app (Universal `arm64` + `x86_64`, built with Swift + `WKWebView`):

- **Option A: Homebrew (`brew install`) — Recommended (auto-clears Gatekeeper quarantine):**
  ```bash
  brew install --cask ahmedz182/tap/pdf-flip-book
  ```

- **Option B: One-Line Terminal Installer:**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Ahmedz182/PDF-Flip-Book/main/scripts/install-mac.sh | bash
  ```

- **Option C: Direct Public Download (`.dmg`):**
  👉 **[Download PDF-Flip-Book-macOS.dmg](https://github.com/Ahmedz182/PDF-Flip-Book/releases/latest/download/PDF-Flip-Book-macOS.dmg)** *(from [GitHub Releases](https://github.com/Ahmedz182/PDF-Flip-Book/releases))*
  1. Open `PDF-Flip-Book-macOS.dmg` and drag **PDF Flip Book.app** into **Applications**.
  2. **First launch (macOS Gatekeeper):** Because the manual DMG download is ad-hoc signed without a paid Apple Developer ID certificate, macOS may show `"PDF Flip Book" Not Opened` on first launch:
     - **System Settings:** Click **Done**, open **System Settings → Privacy & Security**, scroll down, and click **Open Anyway**.
     - **Or Terminal (one-time):**
       ```bash
       xattr -cr "/Applications/PDF Flip Book.app"
       ```

- **Features:**
  - Native macOS Menu Bar (`File → Open PDF… ⌘O`, `Find in PDF… ⌘F`, `View → Toggle Dark Mode ⌘D`, `Toggle Edit & Annotate ⌘E`, `Zoom In/Out/150%/250%`, `Go → Front/End Cover`)
  - Finder **Open With → PDF Flip Book** `.pdf` file association & drag-and-drop support
  - Offline embedded PDF.js engine + custom app icon (`AppIcon.icns`)
- **Build Locally on macOS:**
  ```bash
  npm run mac:build
  ```
  This creates `dist-mac/PDF Flip Book.app` and `dist-mac/PDF-Flip-Book-macOS.dmg`.

---

## Linux Desktop App (`sudo` CLI / `.deb` / `.AppImage` / `.tar.gz`)

Install **PDF Flip Book** as a lightweight native Linux PDF reader (built with C + GTK3 + WebKit2GTK, ~1.5 MB):

- **Option A: One-Line `sudo` Terminal Install (Ubuntu, Debian, Pop!_OS, Fedora, Arch, Mint):**
  ```bash
  curl -fsSL https://raw.githubusercontent.com/Ahmedz182/PDF-Flip-Book/main/scripts/install-linux.sh | sudo bash
  ```

- **Option B: Ubuntu / Debian (`sudo apt install`):**
  ```bash
  curl -fsSLO https://github.com/Ahmedz182/PDF-Flip-Book/releases/latest/download/PDF-Flip-Book-linux-x86_64.deb && sudo apt install -y ./PDF-Flip-Book-linux-x86_64.deb
  ```

- **Option C: Universal AppImage (Fedora / Arch / Any Distro):**
  👉 **[Download PDF-Flip-Book-linux-x86_64.AppImage](https://github.com/Ahmedz182/PDF-Flip-Book/releases/latest/download/PDF-Flip-Book-linux-x86_64.AppImage)**
  ```bash
  chmod +x PDF-Flip-Book-linux-x86_64.AppImage
  ./PDF-Flip-Book-linux-x86_64.AppImage
  ```

- **Option D: Portable Tarball (`.tar.gz`):**
  👉 **[Download PDF-Flip-Book-linux-x86_64.tar.gz](https://github.com/Ahmedz182/PDF-Flip-Book/releases/latest/download/PDF-Flip-Book-linux-x86_64.tar.gz)**
  ```bash
  tar -xzf PDF-Flip-Book-linux-x86_64.tar.gz
  ./PDF-Flip-Book-*/install.sh
  ```

- **Build Locally on Linux:**
  ```bash
  sudo apt-get install -y build-essential pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev
  npm run linux:build
  ```
  This creates `dist-linux/PDF-Flip-Book-linux-x86_64.deb` and `dist-linux/PDF-Flip-Book-linux-x86_64.tar.gz` (plus `.AppImage` when `appimagetool` is installed).

---

## Usage Examples

### 1. Vanilla JS / TypeScript

```ts
import { createPdfFlipbook } from 'universal-pdf-flipbook';

const viewer = createPdfFlipbook('#pdf-container', {
  source: '/books/sample.pdf',
  mode: 'auto', // 'book' | 'single' | 'auto'
  showCover: true,
  theme: 'light', // 'light' | 'dark' | 'auto' | CustomThemeTokens
  pageDarkMode: {
    enabled: 'auto', // Darkens PDF pages automatically when theme is dark
    style: 'smart', // 'smart' | 'invert' | 'sepia-dark'
  },
  book: {
    enabled: true,
    coverMode: 'generated', // 'generated' | 'first-page' | 'image' | 'none'
    coverPreset: 'classic-cloth', // 'classic-cloth' | 'minimal-modern' | 'leather-folio' | 'gradient-glass' | 'bold-typography'
    coverColor: '#2e7d32',
    pageStackEdges: true,
    spineShadow: 0.36,
    dropShadow: true,
    closeAtEnds: true,
  },
  curl: {
    enabled: true,
    duration: 620,
    backsideMode: 'next-page', // 'next-page' | 'translucent' | 'paper'
    dragToFlip: true,
    clickToFlip: true,
    cornerHint: true,
  },
  annotations: {
    enabled: true,
    editable: false,
    persistKey: 'pdf-flipbook-annotations',
  },
  controls: {
    toolbar: 'bottom', // 'top' | 'bottom' | 'floating' | 'none'
  },
});
```

### 2. PDF-Only Embed Mode (Host System Integration)

```ts
createPdfFlipbook('#embed-slot', {
  source: '/books/sample.pdf',
  pdfOnly: true, // Hides toolbar, side arrows, thumbnails, and removes padding
  transparent: true, // Transparent background so host app styles show through
  book: { enabled: false }, // Optional: omit hardcover frame for pure PDF pages
});
```

### 3. Universal Web Component (HTML, Angular, Svelte, Astro)

```ts
import 'universal-pdf-flipbook/web-component';
```

```html
<universal-pdf-viewer
  src="/books/sample.pdf"
  mode="auto"
  cover-mode="generated"
  cover-preset="classic-cloth"
  cover-color="#2e7d32"
  theme="dark"
  page-dark-mode="auto"
  toolbar="bottom"
  style="width: 100%; height: 680px;"
></universal-pdf-viewer>
```

### 4. React / Next.js

> In **Next.js App Router**, add `'use client';` at the top of your component file (or load via `next/dynamic(..., { ssr: false })`) because PDF rendering uses browser `<canvas>`.

```tsx
'use client';

import { PdfFlipbook, usePdfFlipbook } from 'universal-pdf-flipbook/react';

export function BookReader() {
  const ref = usePdfFlipbook();

  return (
    <PdfFlipbook
      ref={ref}
      source="/books/sample.pdf"
      height="700px"
      theme="dark"
      pageDarkMode={{ enabled: 'auto', style: 'smart' }}
      annotations={{ enabled: true, editable: false }}
      book={{
        coverMode: 'generated',
        coverPreset: 'leather-folio',
        coverColor: '#1e3a5f',
      }}
      onPageChange={({ page, totalPages }) => {
        console.log(`Page ${page} of ${totalPages}`);
      }}
    />
  );
}
```

### 5. Vue 3

```vue
<script setup lang="ts">
import { PdfFlipbook } from 'universal-pdf-flipbook/vue';
</script>

<template>
  <PdfFlipbook
    source="/books/sample.pdf"
    height="700px"
    theme="dark"
    :page-dark-mode="{ enabled: 'auto', style: 'smart' }"
    :book="{ coverMode: 'generated', coverPreset: 'minimal-modern', coverColor: '#2e7d32' }"
    @page-change="(e) => console.log(e.page)"
  />
</template>
```

---

## Configuration Reference

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `source` | `string \| URL \| ArrayBuffer \| Uint8Array \| Blob \| { url } \| { data } \| { customPages }` | `undefined` | PDF source or custom canvas page source |
| `workerSrc` | `string` | auto-resolved | Custom URL to `pdf.worker.min.mjs` |
| `mode` | `'book' \| 'single' \| 'auto'` | `'auto'` | 2-page spread, 1-page flip, or responsive |
| `breakpoint` | `number` | `720` | Width (px) below which `'auto'` switches to `'single'` |
| `initialPage` | `number` | `1` | Initial 1-based page number to display |
| `rememberPage` | `boolean \| 'storage' \| 'hash'` | `true` | Preserve reading page across link/page refreshes (`'hash'` syncs `#page=N` in URL) |
| `showCover` | `boolean` | `true` | Closed front cover on start and closed back cover at end |
| `book.coverMode` | `'generated' \| 'first-page' \| 'image' \| 'none'` | `'generated'` | Auto-titled hardcover, PDF page 1 as cover, custom image, or none |
| `book.coverPreset` | `'classic-cloth' \| 'minimal-modern' \| 'leather-folio' \| 'gradient-glass' \| 'bold-typography'` | `'classic-cloth'` | Built-in hardcover design preset for front & back covers |
| `book.coverTitle` | `string` | auto PDF title | Override front cover title (defaults to PDF metadata or filename) |
| `book.backCoverTitle` | `string` | auto / `Finis` | Override back cover title |
| `book.coverColor` | `string` | `'#141518'` | Hardcover base color (`Classic Black` default) |
| `book.closeAtEnds` | `boolean` | `true` | Render start/end spreads as a centered closed book |
| `pageDarkMode` | `boolean \| 'auto' \| Partial<PageDarkModeConfig>` | `'auto'` | Darkens rendered PDF pages (`'smart'`, `'invert'`, or `'sepia-dark'`) |
| `annotations` | `Partial<AnnotationsConfig>` | `{ enabled: true, editable: false }` | Text-snapped highlights, underline, inline text, sticky notes, pen, shapes, eraser, undo/redo, JSON export |
| `controls.showSearch` | `boolean` | `true` | Built-in PDF text search (`⌘F` / `Ctrl+F`, `viewer.search(query)`, match highlights & jump) |
| `zoom` | `Partial<ZoomConfig>` | `{ min: 0.5, max: 5, step: 0.25 }` | Zoom range (`50%–500%`), pinch/wheel zoom, and drag-to-pan when zoomed |
| `copyright` | `boolean \| string \| Partial<CopyrightConfig>` | `{ enabled: true, showAtEnd: true, showOnPages: false }` | Clickable copyright line at book end (and optionally on all pages) |
| `pdfOnly` | `boolean` | `false` | Chromeless mode showing only the PDF without toolbars, arrows, or padding |
| `transparent` | `boolean` | `false` | Transparent background for seamless host integration |
| `rtl` | `boolean` | `false` | Right-to-left reading direction |
| `theme` | `'light' \| 'dark' \| 'yellow' \| 'auto' \| CustomThemeTokens` | `'light'` | UI theme preset (including Warm Yellow) or custom CSS variable tokens |

---

## Project Structure

```text
├── src/
│   ├── core/
│   │   ├── annotations.ts       # AnnotationStore, text-snap & hit-testing, canvas draw
│   │   ├── config.ts            # DEFAULT_CONFIG, deep merge, numeric clamping
│   │   ├── copyright-links.ts   # Segmented copyright renderer & exact link hitboxes
│   │   ├── cover-renderer.ts    # 5 hardcover presets + image cover cache
│   │   ├── curl-math.ts         # Spine-constrained 2D corner-curl & reflection matrix
│   │   ├── flipbook-renderer.ts # Canvas book frame, page stacks, dark filter & curl renderer
│   │   ├── icons.ts             # Inline SVG icons (zero external dependencies)
│   │   ├── pdf-engine.ts        # pdfjs-dist wrapper, LRU cache, metadata & text rects
│   │   ├── spread.ts            # Spread mapping (closed-front, open, closed-back, single)
│   │   ├── styles.ts            # Scoped auto-injected CSS & theme tokens
│   │   └── viewer.ts            # Imperative PdfFlipbookViewer controller
│   ├── adapters/
│   │   ├── react.tsx            # React <PdfFlipbook /> & usePdfFlipbook()
│   │   └── vue.ts               # Vue 3 <PdfFlipbook />
│   ├── web-component.ts         # <universal-pdf-viewer> Shadow-DOM Custom Element
│   ├── types.ts                 # Full TypeScript configuration & event interfaces
│   └── index.ts                 # Public package entrypoint
├── example/                     # Interactive Vite demo + live configurator + sample.pdf
├── scripts/                     # Offline sample PDF generator
├── tests/                       # Vitest unit test suites
└── docs/screenshots/            # Live rendered screenshots
```

---

## Local Development

```bash
npm install
npm run typecheck
npm test
npm run build
npm run demo
```

---

## Copyright & License

MIT License — Copyright (c) 2026 [**Ahmed Fayyaz**](https://ahmedfayyaz.vercel.app) ([iamahmedfayyaz@gmail.com](mailto:iamahmedfayyaz@gmail.com)). See [LICENSE](./LICENSE).
