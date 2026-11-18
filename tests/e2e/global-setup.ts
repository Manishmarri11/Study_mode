import { execSync } from 'node:child_process';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * 1. Builds the test-only extension variant (FW_E2E=1 -> .output-e2e).
 * 2. Starts a tiny HTTP server that answers for every hostname. Chrome is pointed at it
 *    with --host-resolver-rules, so http://blocked.example etc. are served locally.
 *    It records every request so tests can detect if a blocked page ever hit the network.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  if (!process.env.FW_SKIP_BUILD) {
    execSync('npx wxt build', { stdio: 'inherit', env: { ...process.env, FW_E2E: '1' } });
  }

  const hits: string[] = [];
  const server = http.createServer((req, res) => {
    const host = (req.headers.host ?? '').split(':')[0] ?? '';
    const path = req.url ?? '/';
    if (path === '/__hits') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(hits));
      return;
    }
    if (path === '/__reset') {
      hits.length = 0;
      res.end('ok');
      return;
    }
    hits.push(`${host}${path}`);
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(page(host, path));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  process.env.FW_SITE_PORT = String((server.address() as AddressInfo).port);

  return () => new Promise<void>((r) => server.close(() => r()));
}

function page(host: string, path: string): string {
  return `<!doctype html><title>${host}${path}</title>
<h1 id="where">${host}${path}</h1>
<a id="blank" href="http://blocked.example/from-blank" target="_blank">blank</a>
<a id="same" href="http://blocked.example/from-link">same</a>
<button id="open" onclick="window.open('http://blocked.example/from-open')">open</button>`;
}
