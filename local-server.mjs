import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const address = '127.0.0.1';
const port = 43178;
const signature = 'orihuela-election-viewer';
const assets = new Map([
  ['/', ['index.html', 'text/html']],
  ['/index.html', ['index.html', 'text/html']],
  ['/styles.css', ['styles.css', 'text/css']],
  ['/app.js', ['app.js', 'text/javascript']],
  ['/datos.js', ['datos.js', 'text/javascript']],
  ['/mapbox.local.js', ['mapbox.local.js', 'text/javascript']],
]);

export async function startLocalServer(portNumber = port) {
  const server = createServer(async (request, response) => {
    if (request.headers.host !== `${address}:${server.address().port}`) {
      response.writeHead(403).end();
      return;
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    const path = request.url.split('?', 1)[0];
    const headers = { 'Cache-Control': 'no-store', 'Cross-Origin-Resource-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' };
    if (path === '/favicon.ico') {
      response.writeHead(204, headers).end();
      return;
    }
    if (path === '/__orihuela_health') {
      response.writeHead(200, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end(signature);
      return;
    }

    const asset = assets.get(path);
    if (!asset) { response.writeHead(404, headers).end(); return; }
    const [filename, type] = asset;
    try {
      const data = await readFile(new URL(`./dist/${filename}`, import.meta.url));
      response.writeHead(200, { ...headers, 'Content-Type': `${type}; charset=utf-8`, 'Content-Length': data.length });
      response.end(request.method === 'HEAD' ? undefined : data);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500, headers).end();
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(portNumber, address, resolve);
  });
  return server;
}

function openBrowser(url) {
  const child = spawn('cmd.exe', ['/d', '/c', `start "" "${url}"`], { detached: true, stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true });
  child.on('error', () => console.log(`Abre esta dirección en Edge o Chrome: ${url}`));
  child.unref();
}

async function launch() {
  let server;
  try {
    server = await startLocalServer();
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
    const existing = `http://${address}:${port}`;
    const health = await fetch(`${existing}/__orihuela_health`, { signal: AbortSignal.timeout(1000) }).then(response => response.ok ? response.text() : '').catch(() => '');
    if (health === signature) { openBrowser(existing); return; }
    server = await startLocalServer(0);
  }

  const url = `http://${address}:${server.address().port}`;
  console.log(`Mapa electoral de Orihuela: ${url}`);
  console.log('Deja esta ventana abierta mientras uses el visor. Para pararlo, pulsa Ctrl+C.');
  openBrowser(url);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  launch().catch(error => { console.error(`No se pudo abrir el visor: ${error.message}`); process.exitCode = 1; });
}
