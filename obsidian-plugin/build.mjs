// Builds the whatchadoin Obsidian plugin.
//   node build.mjs                    -> release files in obsidian-plugin/dist/ (main.js, manifest.json, styles.css)
//   node build.mjs --vault <path>     -> also installs them into <path>/.obsidian/plugins/whatchadoin/
// The app is built into one HTML file (vite + vite-plugin-singlefile) and embedded into main.js,
// so a release is exactly the three files Obsidian, BRAT and the community store download.
// The plugin manifest lives at the repo root (manifest.json), where Obsidian and BRAT look for it.
import { build as esbuild } from 'esbuild';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(here, '..');
const out = path.join(here, 'dist');
const manifestPath = path.join(appRoot, 'manifest.json');

const argv = process.argv.slice(2);
const vaultArg = argv.includes('--vault') ? argv[argv.indexOf('--vault') + 1] : process.env.WCD_VAULT;
if (argv.includes('--vault') && !vaultArg) throw new Error('--vault needs a path');
const expand = (p) => (p.startsWith('~/') ? path.join(os.homedir(), p.slice(2)) : p);

// Resolve vite + react plugin from the app's node_modules, singlefile from this folder.
const appRequire = createRequire(path.join(appRoot, 'package.json'));
const { build: viteBuild } = await import(pathToFileURL(appRequire.resolve('vite')).href);
const react = (await import(pathToFileURL(appRequire.resolve('@vitejs/plugin-react')).href)).default;
const { viteSingleFile } = await import('vite-plugin-singlefile');

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const tmpApp = fs.mkdtempSync(path.join(os.tmpdir(), 'wcd-app-'));

await viteBuild({
  root: appRoot,
  configFile: false,
  logLevel: 'warn',
  base: './',
  plugins: [react(), viteSingleFile()],
  resolve: { tsconfigPaths: true },
  build: { outDir: tmpApp, emptyOutDir: true, chunkSizeWarningLimit: 100000 },
});

// The iframe is a srcdoc document: drop the page CSP and the manifest/icon links, which cannot resolve there.
let html = fs.readFileSync(path.join(tmpApp, 'index.html'), 'utf8');
fs.rmSync(tmpApp, { recursive: true, force: true });
html = html
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/i, '')
  .replace(/<link rel="manifest"[^>]*>/i, '')
  .replace(/<link rel="icon"[^>]*>/i, '');

await esbuild({
  entryPoints: [path.join(here, 'main.ts')],
  bundle: true,
  format: 'cjs',
  target: 'es2020',
  platform: 'browser',
  external: ['obsidian', 'electron'],
  define: { __WCD_APP_HTML__: JSON.stringify(html) },
  outfile: path.join(out, 'main.js'),
  logLevel: 'warning',
});
fs.copyFileSync(manifestPath, path.join(out, 'manifest.json'));
fs.copyFileSync(path.join(here, 'styles.css'), path.join(out, 'styles.css'));

const kb = (f) => `${Math.round(fs.statSync(path.join(out, f)).size / 1024)} KB`;
console.log(`built ${out}: main.js ${kb('main.js')}, manifest.json, styles.css`);

if (vaultArg) {
  const vault = path.resolve(expand(vaultArg));
  if (!fs.existsSync(path.join(vault, '.obsidian'))) throw new Error(`${vault} is not an Obsidian vault (no .obsidian folder)`);
  const install = path.join(vault, '.obsidian', 'plugins', 'whatchadoin');
  fs.mkdirSync(install, { recursive: true });
  for (const f of ['main.js', 'manifest.json', 'styles.css']) fs.copyFileSync(path.join(out, f), path.join(install, f));
  // The app used to ship as a separate file; remove the stale copy so it is not mistaken for the live one.
  fs.rmSync(path.join(install, 'whatchadoin-app.html'), { force: true });
  console.log(`installed to ${install}`);
}
