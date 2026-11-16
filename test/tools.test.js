'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { createServer } = require('../tools/review-server.js');
const { buildDoc } = require('../tools/draft-labels.js');

test('draft: a behavior line is forced to behavior and disagreements are flagged', () => {
  const lines = ['Matching - 80%', 'Tantrum - 2 episodes', 'Echo fading'];
  const doc = buildDoc('t', lines, ['program', 'program', 'program'], 'fake-model');
  assert.equal(doc.reviewed, false);
  assert.equal(doc.lines[0].agree, true);
  assert.equal(doc.lines[1].label, 'behavior');
  assert.equal(doc.lines[1].model, 'program');
  assert.equal(doc.lines[2].label, 'program');
  assert.equal(doc.lines[2].rules, 'technique');
  assert.equal(doc.lines[2].agree, false);
});

function request(port, method, p, body, headers) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : null;
    const req = http.request({ host: '127.0.0.1', port: port, method: method, path: p, headers: Object.assign({ 'content-type': 'application/json' }, headers || {}) }, res => {
      let out = '';
      res.on('data', c => { out += c; });
      res.on('end', () => { let j = null; try { j = JSON.parse(out); } catch (e) { /* html */ } resolve({ status: res.statusCode, json: j, text: out }); });
    });
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('review server: list, read, save, and refuse anything unsafe', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wrapup-review-'));
  const doc = buildDoc('one', ['Matching - 80%', 'Echo fading'], ['program', 'program'], 'fake-model');
  fs.writeFileSync(path.join(dir, 'one.json'), JSON.stringify(doc));
  fs.writeFileSync(path.join(dir, '..secret'), 'nope');

  const server = createServer(dir);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  try {
    const page = await request(port, 'GET', '/');
    assert.equal(page.status, 200);
    assert.match(page.text, /Review labels/);

    const list = await request(port, 'GET', '/api/docs');
    assert.deepEqual(list.json, [{ name: 'one', lines: 2, reviewed: false, needs: 1 }]);

    const got = await request(port, 'GET', '/api/docs/one');
    assert.equal(got.json.lines.length, 2);

    const edited = JSON.parse(JSON.stringify(got.json));
    edited.lines[1].label = 'technique';
    edited.lines[1].confirmed = true;
    edited.reviewed = true;

    assert.equal((await request(port, 'PUT', '/api/docs/one', edited)).status, 403, 'needs the custom header');
    const bad = JSON.parse(JSON.stringify(edited));
    bad.lines[0].label = 'nonsense';
    assert.equal((await request(port, 'PUT', '/api/docs/one', bad, { 'x-wrapup': '1' })).status, 400);
    assert.equal((await request(port, 'PUT', '/api/docs/one', edited, { 'x-wrapup': '1' })).status, 200);

    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'one.json'), 'utf8'));
    assert.equal(saved.lines[1].label, 'technique');
    assert.equal(saved.reviewed, true);
    assert.equal((await request(port, 'GET', '/api/docs')).json[0].needs, 0);

    assert.equal((await request(port, 'GET', '/api/docs/..%2F..%2Fetc%2Fpasswd')).status, 400);
    assert.equal((await request(port, 'GET', '/api/docs/..secret')).status, 400);
    assert.equal((await request(port, 'GET', '/api/docs/nothere')).status, 404);
    assert.equal((await request(port, 'GET', '/api/docs', null, { host: 'evil.example' })).status, 403, 'wrong Host header');
  } finally {
    await new Promise(r => server.close(r));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
