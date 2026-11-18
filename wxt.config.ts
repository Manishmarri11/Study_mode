import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Explicit imports everywhere: easier to read and to unit test.
  imports: false,
  manifest: {
    name: 'Focus Window',
    description: 'Study in a dedicated, distraction-free window. Everything stays in your browser.',
    // Required permissions only. Everything else is optional and requested at the moment of need.
    permissions: ['storage', 'alarms', 'declarativeNetRequest', 'offscreen'],
    optional_permissions: ['notifications'],
    // Host access is requested per domain when the user adds a site, or <all_urls> for allowlist mode.
    optional_host_permissions: ['<all_urls>'],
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
