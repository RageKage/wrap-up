#!/usr/bin/env node
/*
 * Local review screen for drafted labels.
 *
 *   node tools/review-server.js [--dir data/labeled] [--port 5174]
 *
 * Open the printed address in a browser. Listens on this computer only (127.0.0.1), saves straight to the
 * JSON files in the folder, and loads nothing from the internet. Plain node, no dependencies.
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const Reader = require('../js/reader.js');

const ROOT = path.join(__dirname, '..');
const NAME_RE = /^[\w.-]+$/;
const MAX_BODY = 5 * 1024 * 1024;

function cleanDoc(name, d) {
  if (!d || typeof d !== 'object' || !Array.isArray(d.lines)) throw new Error('lines must be a list');
  const lines = d.lines.map((l, i) => {
    if (!l || typeof l.text !== 'string') throw new Error('line ' + (i + 1) + ' has no text');
    if (Reader.LABELS.indexOf(l.label) === -1) throw new Error('line ' + (i + 1) + ' has an unknown label');
    return {
      text: l.text, label: l.label,
      model: Reader.LABELS.indexOf(l.model) === -1 ? null : l.model,
      rules: Reader.LABELS.indexOf(l.rules) === -1 ? null : l.rules,
      agree: !!l.agree, confirmed: !!l.confirmed
    };
  });
  return {
    name: name,
    createdAt: typeof d.createdAt === 'string' ? d.createdAt : null,
    model: typeof d.model === 'string' ? d.model : null,
    reviewed: !!d.reviewed,
    updatedAt: new Date().toISOString(),
    lines: lines
  };
}

function createServer(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (name) => path.join(dir, name + '.json');
  const send = (res, code, body, type) => {
    res.writeHead(code, { 'content-type': type || 'application/json', 'cache-control': 'no-store' });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };

  return http.createServer((req, res) => {
    const host = (req.headers.host || '').split(':')[0];
    if (host !== '127.0.0.1' && host !== 'localhost') return send(res, 403, { error: 'bad host' });
    const p = new URL(req.url, 'http://local').pathname;

    if (req.method === 'GET' && p === '/') {
      return send(res, 200, fs.readFileSync(path.join(__dirname, 'review.html'), 'utf8'), 'text/html; charset=utf-8');
    }

    if (req.method === 'GET' && p === '/api/docs') {
      const list = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => {
        const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        return { name: d.name || f.replace(/\.json$/, ''), lines: d.lines.length, reviewed: !!d.reviewed, needs: d.lines.filter(l => !l.agree && !l.confirmed).length };
      });
      return send(res, 200, list);
    }

    const m = /^\/api\/docs\/([^/]+)$/.exec(p);
    if (m) {
      let name;
      try { name = decodeURIComponent(m[1]); } catch (e) { return send(res, 400, { error: 'bad name' }); }
      if (!NAME_RE.test(name) || name.indexOf('..') !== -1) return send(res, 400, { error: 'bad name' });

      if (req.method === 'GET') {
        if (!fs.existsSync(file(name))) return send(res, 404, { error: 'not found' });
        return send(res, 200, fs.readFileSync(file(name), 'utf8'));
      }
      if (req.method === 'PUT') {
        if (req.headers['x-wrapup'] !== '1') return send(res, 403, { error: 'missing header' });
        if (!fs.existsSync(file(name))) return send(res, 404, { error: 'not found' });
        let size = 0;
        const chunks = [];
        req.on('data', c => { size += c.length; if (size > MAX_BODY) { req.destroy(); } else chunks.push(c); });
        req.on('end', () => {
          try {
            const doc = cleanDoc(name, JSON.parse(Buffer.concat(chunks).toString('utf8')));
            fs.writeFileSync(file(name), JSON.stringify(doc, null, 1));
            send(res, 200, { ok: true, updatedAt: doc.updatedAt });
          } catch (e) {
            send(res, 400, { error: e.message });
          }
        });
        return;
      }
    }
    send(res, 404, { error: 'not found' });
  });
}

function arg(name) { const i = process.argv.indexOf('--' + name); return i === -1 ? null : process.argv[i + 1]; }

if (require.main === module) {
  const dir = path.resolve(arg('dir') || path.join(ROOT, 'data', 'labeled'));
  const port = parseInt(arg('port') || '5174', 10);
  createServer(dir).listen(port, '127.0.0.1', () => {
    console.log('Review screen: http://127.0.0.1:' + port + '   (folder: ' + dir + ')');
    console.log('Ctrl+C to stop.');
  });
}

module.exports = { createServer, cleanDoc };
