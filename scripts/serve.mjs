#!/usr/bin/env node
// Local preview: serves site/ with data/ mounted at /data. Usage: npm run serve [-- --port 8000]
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
const port = Number(process.argv[process.argv.indexOf('--port') + 1]) || 8000;
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
http.createServer(async (req, res) => {
  let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
  if (p.endsWith('/')) p += 'index.html';
  const file = p.startsWith('/data/') ? join('.', p) : join('site', p);
  try {
    if (!(await stat(file)).isFile()) throw 0;
    res.setHeader('content-type', types[extname(file)] || 'application/octet-stream');
    res.end(await readFile(file));
  } catch { res.statusCode = 404; res.end('Not found'); }
}).listen(port, () => console.log(`Dashboard: http://localhost:${port}`));
