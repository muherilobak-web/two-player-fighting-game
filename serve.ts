// serve.ts — server lokal kecil untuk pengembangan: melayani folder game
// di http://localhost:8080 (buka http://localhost:8080/ untuk main).
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, normalize } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const gameDir = join(here, 'game');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png'
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost:8080');
    let rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname).replace(/^\/+/, '');
    const filePath = normalize(join(gameDir, rel));
    if (!filePath.startsWith(gameDir)) {
      res.writeHead(403); res.end('Forbidden'); return;
    }
    const ext = filePath.slice(filePath.lastIndexOf('.'));
    const data = await readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
    res.end(data);
  } catch {
    res.writeHead(404); res.end('Not found');
  }
});

server.listen(8080, () => {
  console.log('Duel Elemen berjalan di http://localhost:8080/');
});
