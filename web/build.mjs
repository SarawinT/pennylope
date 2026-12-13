// Builds the browser app from src/ into static/, which the Go binary embeds.
//   node build.mjs          one build (run before `go build`)
//   node build.mjs --watch  rebuild on every save (with PENNYLOPE_STATIC=$PWD/web/static for development)
import * as esbuild from 'esbuild';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const dir = new URL('.', import.meta.url).pathname;
const at = p => dir + p;

const app = {
  entryPoints: [at('src/main.ts')],
  outfile: at('static/app.js'),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  charset: 'utf8',
  sourcemap: 'linked',
  legalComments: 'none',
  logLevel: 'info',
};

// The service worker's cache name follows the app shell's contents, so a new build always replaces
// the old offline copy (no more bumping a version by hand).
async function buildWorker() {
  const h = createHash('sha256');
  for (const f of ['static/app.js', 'static/style.css', 'static/index.html', 'static/manifest.webmanifest']) h.update(readFileSync(at(f)));
  await esbuild.build({
    entryPoints: [at('src/sw/sw.ts')],
    outfile: at('static/sw.js'),
    bundle: true,
    format: 'iife',
    target: 'es2022',
    define: { __CACHE__: JSON.stringify('pennylope-' + h.digest('hex').slice(0, 10)) },
    logLevel: 'warning',
  });
}

if (watch) {
  const ctx = await esbuild.context({
    ...app,
    plugins: [{ name: 'worker', setup: b => b.onEnd(r => { if (!r.errors.length) return buildWorker(); }) }],
  });
  await ctx.watch();
  console.log('Watching src/ for changes…');
} else {
  await esbuild.build(app);
  await buildWorker();
}
