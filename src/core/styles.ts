export const VIEWER_STYLE_ID = 'universal-pdf-flipbook-styles';

export const VIEWER_CSS = `
.upv-root {
  --upv-bg: #f4f5f7;
  --upv-toolbar-bg: rgba(255, 255, 255, 0.92);
  --upv-toolbar-text: #1e293b;
  --upv-toolbar-hover: rgba(15, 23, 42, 0.07);
  --upv-accent: #2e7d32;
  --upv-border: rgba(15, 23, 42, 0.12);
  --upv-panel-bg: #ffffff;
  --upv-muted: #64748b;

  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 360px;
  background: var(--upv-bg);
  color: var(--upv-toolbar-text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
  overflow: hidden;
  user-select: none;
  box-sizing: border-box;
}

.upv-root *,
.upv-root *::before,
.upv-root *::after {
  box-sizing: border-box;
}

.upv-root[data-theme="dark"] {
  --upv-bg: #12151a;
  --upv-toolbar-bg: rgba(24, 28, 35, 0.92);
  --upv-toolbar-text: #e2e8f0;
  --upv-toolbar-hover: rgba(255, 255, 255, 0.09);
  --upv-accent: #4caf50;
  --upv-border: rgba(255, 255, 255, 0.12);
  --upv-panel-bg: #1c2129;
  --upv-muted: #94a3b8;
}

.upv-root[data-theme="yellow"] {
  --upv-bg: #fef3c7;
  --upv-toolbar-bg: rgba(254, 249, 195, 0.94);
  --upv-toolbar-text: #422006;
  --upv-toolbar-hover: rgba(180, 83, 9, 0.11);
  --upv-accent: #ca8a04;
  --upv-border: rgba(180, 83, 9, 0.22);
  --upv-panel-bg: #fefce8;
  --upv-muted: #854d0e;
}

.upv-root[data-transparent="true"] {
  --upv-bg: transparent;
}

.upv-root[data-pdf-only="true"] .upv-stage-wrap {
  padding: 0;
}

.upv-body {
  position: relative;
  flex: 1 1 auto;
  display: flex;
  min-height: 0;
  overflow: hidden;
}

.upv-stage-wrap {
  position: relative;
  flex: 1 1 auto;
  display: flex;
  overflow: auto;
  padding: 10px;
  min-width: 0;
  min-height: 0;
}

.upv-stage {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin: auto;
}

.upv-canvas {
  display: block;
  touch-action: none;
  cursor: default;
}

/* Side navigation arrows (subtle hover zones on left/right of stage) */
.upv-nav-arrow {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  z-index: 5;
  width: 38px;
  height: 54px;
  border: 1px solid var(--upv-border);
  border-radius: 10px;
  background: var(--upv-toolbar-bg);
  color: var(--upv-toolbar-text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  opacity: 0.72;
  backdrop-filter: blur(8px);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.08);
  transition: opacity 0.15s ease, transform 0.15s ease, background 0.15s ease;
}

.upv-nav-arrow:hover:not(:disabled) {
  opacity: 1;
  background: var(--upv-panel-bg);
}

.upv-nav-arrow:disabled {
  opacity: 0.22;
  cursor: not-allowed;
}

.upv-nav-arrow--prev {
  left: 12px;
}

.upv-nav-arrow--next {
  right: 12px;
}

/* Toolbar */
.upv-toolbar {
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px;
  background: var(--upv-toolbar-bg);
  border-top: 1px solid var(--upv-border);
  backdrop-filter: blur(10px);
  font-size: 13px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.upv-root[data-toolbar="top"] .upv-toolbar {
  order: -1;
  border-top: none;
  border-bottom: 1px solid var(--upv-border);
}

.upv-root[data-toolbar="floating"] .upv-toolbar {
  position: absolute;
  left: 50%;
  bottom: 16px;
  transform: translateX(-50%);
  border: 1px solid var(--upv-border);
  border-radius: 12px;
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.14);
  max-width: calc(100% - 32px);
}

.upv-toolbar-group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.upv-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 30px;
  height: 30px;
  padding: 0 7px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--upv-toolbar-text);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.14s ease, color 0.14s ease;
}

.upv-btn:hover:not(:disabled) {
  background: var(--upv-toolbar-hover);
}

.upv-btn[aria-pressed="true"] {
  background: color-mix(in srgb, var(--upv-accent) 16%, transparent);
  color: var(--upv-accent);
}

.upv-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.upv-btn svg {
  width: 16px;
  height: 16px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.upv-divider {
  width: 1px;
  height: 18px;
  background: var(--upv-border);
  margin: 0 4px;
}

.upv-page-indicator {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-variant-numeric: tabular-nums;
  color: var(--upv-muted);
}

.upv-page-input {
  width: 46px;
  height: 26px;
  padding: 0 6px;
  border: 1px solid var(--upv-border);
  border-radius: 5px;
  background: var(--upv-panel-bg);
  color: var(--upv-toolbar-text);
  font-size: 12.5px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.upv-page-input:focus {
  outline: 2px solid var(--upv-accent);
  outline-offset: -1px;
}

.upv-zoom-label {
  min-width: 46px;
  text-align: center;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  color: var(--upv-muted);
}

.upv-zoom-control {
  position: relative;
  display: inline-flex;
  align-items: center;
}

.upv-zoom-trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--upv-toolbar-text);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background 0.14s ease, border-color 0.14s ease;
}

.upv-zoom-trigger:hover,
.upv-zoom-trigger[aria-expanded="true"] {
  background: var(--upv-toolbar-hover);
  border-color: var(--upv-border);
}

.upv-zoom-trigger svg {
  width: 12px;
  height: 12px;
  stroke: currentColor;
  fill: none;
  stroke-width: 2.1;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0.72;
}

.upv-zoom-menu {
  position: absolute;
  left: 50%;
  bottom: calc(100% + 8px);
  transform: translateX(-50%);
  min-width: 112px;
  padding: 4px;
  border-radius: 10px;
  background: var(--upv-panel-bg);
  border: 1px solid var(--upv-border);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.16);
  backdrop-filter: blur(12px);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 40;
}

.upv-zoom-menu[hidden] {
  display: none;
}

.upv-root[data-toolbar="top"] .upv-zoom-menu {
  bottom: auto;
  top: calc(100% + 8px);
}

.upv-zoom-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  padding: 5px 9px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--upv-toolbar-text);
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  text-align: left;
  cursor: pointer;
}

.upv-zoom-item:hover {
  background: var(--upv-toolbar-hover);
}

.upv-zoom-item[data-active="true"] {
  background: color-mix(in srgb, var(--upv-accent) 14%, transparent);
  color: var(--upv-accent);
  font-weight: 600;
}

/* Thumbnails Drawer */
.upv-thumbs {
  width: 184px;
  flex-shrink: 0;
  background: var(--upv-panel-bg);
  border-right: 1px solid var(--upv-border);
  overflow-y: auto;
  padding: 12px 10px;
  display: none;
  flex-direction: column;
  gap: 10px;
}

.upv-thumbs[data-open="true"] {
  display: flex;
}

.upv-thumb-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  padding: 6px;
  border: 2px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--upv-muted);
  cursor: pointer;
  transition: border-color 0.14s ease, background 0.14s ease;
}

.upv-thumb-item:hover {
  background: var(--upv-toolbar-hover);
}

.upv-thumb-item[data-active="true"] {
  border-color: var(--upv-accent);
  color: var(--upv-toolbar-text);
}

.upv-thumb-canvas {
  display: block;
  max-width: 100%;
  border-radius: 3px;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
  background: #fff;
}

.upv-thumb-label {
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

/* Loading & Error Overlays */
.upv-overlay {
  position: absolute;
  inset: 0;
  z-index: 20;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  background: color-mix(in srgb, var(--upv-bg) 88%, transparent);
  backdrop-filter: blur(4px);
  text-align: center;
}

.upv-overlay[hidden] {
  display: none;
}

.upv-spinner {
  width: 32px;
  height: 32px;
  border: 3px solid var(--upv-border);
  border-top-color: var(--upv-accent);
  border-radius: 50%;
  animation: upv-spin 0.8s linear infinite;
}

.upv-error-box {
  max-width: 380px;
  padding: 18px 22px;
  border-radius: 10px;
  background: var(--upv-panel-bg);
  border: 1px solid var(--upv-border);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.12);
}

.upv-error-title {
  margin: 0 0 6px;
  font-size: 15px;
  font-weight: 600;
}

.upv-error-msg {
  margin: 0;
  font-size: 13px;
  color: var(--upv-muted);
  word-break: break-word;
}

/* Annotation Edit Sub-Toolbar */
.upv-edit-bar {
  position: absolute;
  top: 12px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 16;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 10px;
  border-radius: 11px;
  background: var(--upv-toolbar-bg);
  border: 1px solid var(--upv-border);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
  backdrop-filter: blur(10px);
  max-width: calc(100% - 24px);
  flex-wrap: wrap;
}

.upv-edit-bar[hidden] {
  display: none;
}

.upv-color-dot {
  width: 18px;
  height: 18px;
  border-radius: 999px;
  border: 2px solid transparent;
  padding: 0;
  cursor: pointer;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.18);
  transition: transform 0.12s ease;
}

.upv-color-dot[aria-pressed="true"] {
  border-color: var(--upv-toolbar-text);
  transform: scale(1.12);
}

.upv-color-picker {
  width: 22px;
  height: 22px;
  border: none;
  padding: 0;
  background: transparent;
  cursor: pointer;
}

.upv-inline-editor {
  position: absolute;
  z-index: 18;
  min-width: 150px;
  min-height: 36px;
  padding: 6px 8px;
  border-radius: 6px;
  border: 2px solid var(--upv-accent);
  background: var(--upv-panel-bg);
  color: var(--upv-toolbar-text);
  font-family: inherit;
  font-size: 14px;
  font-weight: 600;
  resize: both;
  box-shadow: 0 8px 22px rgba(0, 0, 0, 0.18);
}

.upv-note-popover {
  position: absolute;
  z-index: 19;
  width: 240px;
  padding: 10px;
  border-radius: 10px;
  background: var(--upv-panel-bg);
  border: 1px solid var(--upv-border);
  color: var(--upv-toolbar-text);
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.22);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.upv-note-popover[hidden] {
  display: none;
}

.upv-note-textarea {
  width: 100%;
  min-height: 74px;
  padding: 7px 8px;
  border-radius: 6px;
  border: 1px solid var(--upv-border);
  background: var(--upv-bg);
  color: var(--upv-toolbar-text);
  font-family: inherit;
  font-size: 12.5px;
  resize: vertical;
}

.upv-note-actions {
  display: flex;
  justify-content: space-between;
  gap: 6px;
}

/* Search Bar */
.upv-search-bar {
  position: absolute;
  top: 12px;
  right: 14px;
  z-index: 17;
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 5px 8px;
  border-radius: 10px;
  background: var(--upv-toolbar-bg);
  border: 1px solid var(--upv-border);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.14);
  backdrop-filter: blur(10px);
}

.upv-search-bar[hidden] {
  display: none;
}

.upv-root[data-edit-open="true"] .upv-search-bar {
  top: 66px;
}

.upv-search-input {
  width: 176px;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--upv-border);
  border-radius: 6px;
  background: var(--upv-panel-bg);
  color: var(--upv-toolbar-text);
  font-size: 12.5px;
}

.upv-search-input:focus {
  outline: 2px solid var(--upv-accent);
  outline-offset: -1px;
}

.upv-search-count {
  min-width: 52px;
  text-align: center;
  font-size: 11.5px;
  font-variant-numeric: tabular-nums;
  color: var(--upv-muted);
}

@keyframes upv-spin {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 600px) {
  .upv-stage-wrap {
    padding: 10px;
  }
  .upv-nav-arrow {
    width: 30px;
    height: 44px;
  }
  .upv-thumbs {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    z-index: 15;
    box-shadow: 8px 0 24px rgba(0, 0, 0, 0.16);
  }
}
`;

export function injectViewerStyles(target: Document | ShadowRoot = document): void {
  const existing =
    target instanceof Document
      ? target.getElementById(VIEWER_STYLE_ID)
      : target.querySelector(`#${VIEWER_STYLE_ID}`);
  if (existing) return;

  const style = document.createElement('style');
  style.id = VIEWER_STYLE_ID;
  style.textContent = VIEWER_CSS;

  if (target instanceof Document) {
    target.head.appendChild(style);
  } else {
    target.appendChild(style);
  }
}
