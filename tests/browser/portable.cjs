/* Chromium vient du registre npm : pas d'apt ni de téléchargement CDN en CI. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {brotliDecompressSync} = require('node:zlib');
const {execFileSync} = require('node:child_process');

module.exports = async function portableOptions() {
  if (process.platform !== 'linux' || process.arch !== 'x64') {
    throw new Error('Le Chromium portable CI nécessite Linux x64. Utilisez Playwright standard sur les autres plateformes.');
  }
  const {default: Chromium} = await import('@sparticuz/chromium');
  const bin = path.resolve(path.dirname(require.resolve('@sparticuz/chromium')), '../bin');
  const libs = fs.mkdtempSync(path.join(os.tmpdir(), 'matchlab-chromium-libs-'));
  const archive = brotliDecompressSync(fs.readFileSync(path.join(bin, 'al2023.tar.br')));
  execFileSync('tar', ['-xf', '-', '-C', libs], {input:archive});
  return {
    executablePath: await Chromium.executablePath(), args: Chromium.args,
    env: {...process.env, LD_LIBRARY_PATH:[path.join(libs,'lib'),process.env.LD_LIBRARY_PATH].filter(Boolean).join(':')}
  };
};
