import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const activeServers = new Map<string, { server: http.Server; url: string }>();

export function serveProjectDist(distDir: string): Promise<string> {
  const resolvedDist = path.resolve(distDir);
  const existing = activeServers.get(resolvedDist);
  if (existing) {
    return Promise.resolve(existing.url);
  }

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        let relPath: string;
        try {
          relPath = decodeURIComponent(reqUrl.pathname);
        } catch {
          res.writeHead(400);
          res.end('Bad Request');
          return;
        }
        if (relPath === '/' || relPath === '') {
          relPath = '/index.html';
        }

        const safeRel = path.normalize(relPath).replace(/^(\.\.[/\\])+/, '');
        let targetPath = path.resolve(resolvedDist, `.${path.sep}${safeRel}`);

        const relToDist = path.relative(resolvedDist, targetPath);
        if (!relToDist || relToDist.startsWith('..') || path.isAbsolute(relToDist)) {
          res.writeHead(403);
          res.end('Forbidden');
          return;
        }

        if (!fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
          const fallback = path.join(resolvedDist, 'index.html');
          if (!fs.existsSync(fallback)) {
            res.writeHead(404);
            res.end('Not Found');
            return;
          }
          targetPath = fallback;
        }

        const ext = path.extname(targetPath).toLowerCase();
        const contentType = MIME_TYPES[ext] ?? 'application/octet-stream';
        const data = fs.readFileSync(targetPath);
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(data);
      } catch {
        res.writeHead(500);
        res.end('Internal Error');
      }
    });

    server.on('error', (err) => {
      reject(err);
    });

    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Não foi possível abrir porta local para o projeto.'));
        return;
      }
      const url = `http://127.0.0.1:${address.port}/`;
      activeServers.set(resolvedDist, { server, url });
      resolve(url);
    });
  });
}

export function closeAllProjectServers(): void {
  for (const entry of activeServers.values()) {
    try {
      entry.server.close();
    } catch {
      // Ignora erro ao fechar
    }
  }
  activeServers.clear();
}
