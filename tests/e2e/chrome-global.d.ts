// Code inside page.evaluate / worker.evaluate runs in the extension, where `chrome` exists.
// Typed via WXT's browser types so E2E tests stay type-checked.
declare global {
  const chrome: typeof import('wxt/browser').browser;
}

export {};
