/*
 * Adds a version to every local script and stylesheet URL in a site folder's index.html:
 *   <script src="js/reader.js">  ->  <script src="js/reader.js?v=3f9a1c07d2">
 * The version is a hash of the files' contents. A browser that cached the old files then fetches all the
 * new ones together after a deploy, so it never runs a new app.js with an old reader.js.
 *
 *   node tools/stamp.js <site folder>        (the deploy workflow runs this on its copy of the site)
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function siteHash(dir) {
  const h = crypto.createHash('sha256');
  ['css', 'js'].forEach(d => {
    fs.readdirSync(path.join(dir, d)).filter(f => !f.startsWith('.')).sort().forEach(f => {
      h.update(d + '/' + f);
      h.update(fs.readFileSync(path.join(dir, d, f)));
    });
  });
  return h.digest('hex').slice(0, 10);
}

// Only local js/ and css/ files get a version. Running it twice gives the same result.
function stamp(html, version) {
  return html.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")((?:js|css)\/[^"?#]+)(?:\?v=[^"]*)?(")/g, '$1$2?v=' + version + '$3');
}

module.exports = { siteHash, stamp };

if (require.main === module) {
  const dir = process.argv[2];
  if (!dir) { console.error('usage: node tools/stamp.js <site folder>'); process.exit(1); }
  const file = path.join(dir, 'index.html');
  const v = siteHash(dir);
  fs.writeFileSync(file, stamp(fs.readFileSync(file, 'utf8'), v));
  console.log('stamped ' + file + ' with v=' + v);
}
