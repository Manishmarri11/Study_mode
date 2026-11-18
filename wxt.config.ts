import { defineConfig } from 'wxt';

/**
 * FW_E2E=1 builds a TEST-ONLY variant into .output-e2e with <all_urls> pre-granted, because
 * Playwright cannot click Chrome's permission prompt. Store builds never set this.
 */
const e2e = process.env.FW_E2E === '1';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Explicit imports everywhere: easier to read and to unit test.
  imports: false,
  outDir: e2e ? '.output-e2e' : '.output',
  manifest: {
    name: 'Focus Window',
    description: 'Study in a dedicated, distraction-free window. Everything stays in your browser.',
    // Required permissions only. Everything else is optional and requested at the moment of need.
    permissions: ['storage', 'alarms', 'declarativeNetRequest', 'offscreen'],
    optional_permissions: ['notifications'],
    // Host access is requested per domain when the user asks for it, or <all_urls> for
    // allowlist mode. Never at install (except the test-only e2e build).
    optional_host_permissions: ['<all_urls>'],
    ...(e2e ? { host_permissions: ['<all_urls>'] } : {}),
    web_accessible_resources: [
      // Needed so declarativeNetRequest can redirect web navigations to the block page.
      { resources: ['blocked.html'], matches: ['<all_urls>'] },
    ],
    content_security_policy: {
      extension_pages: "script-src 'self'; object-src 'self'",
    },
    action: { default_title: 'Focus Window' },
  },
});
