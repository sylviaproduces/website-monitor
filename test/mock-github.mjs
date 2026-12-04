// Minimal mock of the GitHub issues API for testing create-issues.mjs
import http from 'node:http';
const issues = []; const log = [];
http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  log.push(`${req.method} ${req.url}`);
  res.setHeader('content-type', 'application/json');
  if (req.url.startsWith('/repos/o/r/labels')) return res.end('{}');
  if (req.method === 'GET' && req.url.startsWith('/repos/o/r/issues?')) return res.end(JSON.stringify(issues));
  if (req.method === 'POST' && req.url === '/repos/o/r/issues') { const i = { number: issues.length + 1, ...JSON.parse(body) }; issues.push(i); return res.end(JSON.stringify(i)); }
  if (req.method === 'POST' && /comments$/.test(req.url)) return res.end('{}');
  if (req.url === '/_log') return res.end(JSON.stringify(log));
  res.statusCode = 404; res.end('{}');
}).listen(8097);
