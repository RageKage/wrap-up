'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { siteHash, stamp } = require('../tools/stamp.js');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('stamp: every local script and stylesheet gets the version, nothing else changes', () => {
  const out = stamp(HTML, 'abc123');
  assert.equal((out.match(/\?v=abc123/g) || []).length, 7); // 1 stylesheet + 6 scripts
  assert.match(out, /href="css\/app\.css\?v=abc123"/);
  assert.match(out, /src="js\/reader\.js\?v=abc123"/);
  assert.match(out, /src="js\/app\.js\?v=abc123"/);
  assert.equal(out.replace(/\?v=abc123/g, ''), HTML); // only the versions were added
});

test('stamp: running it twice, or with a new version, replaces the old one', () => {
  assert.equal(stamp(stamp(HTML, 'aaa'), 'aaa'), stamp(HTML, 'aaa'));
  assert.equal(stamp(stamp(HTML, 'aaa'), 'bbb'), stamp(HTML, 'bbb'));
});

test('stamp: addresses on other servers are left alone', () => {
  const html = '<script src="https://example.com/x.js"></script><link rel="stylesheet" href="https://example.com/a.css"><script src="js/a.js"></script>';
  assert.equal(stamp(html, 'v1'), '<script src="https://example.com/x.js"></script><link rel="stylesheet" href="https://example.com/a.css"><script src="js/a.js?v=v1"></script>');
});

test('siteHash: changes when a file changes, and not otherwise', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wrapup-stamp-'));
  fs.mkdirSync(path.join(dir, 'js')); fs.mkdirSync(path.join(dir, 'css'));
  fs.writeFileSync(path.join(dir, 'js', 'a.js'), 'one');
  fs.writeFileSync(path.join(dir, 'css', 'a.css'), 'body{}');
  const h1 = siteHash(dir);
  assert.equal(siteHash(dir), h1);
  fs.writeFileSync(path.join(dir, 'js', 'a.js'), 'two');
  assert.notEqual(siteHash(dir), h1);
  assert.match(h1, /^[0-9a-f]{10}$/);
});
