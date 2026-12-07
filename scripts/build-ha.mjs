// Assembles a Home Assistant app repository in build/ha-repo:
//   build/ha-repo/repository.yaml
//   build/ha-repo/ready/{config.yaml, Dockerfile, DOCS.md, icon.png, …}
//   build/ha-repo/ready/app/{server, dist, package.json, package-lock.json, ha-start.mjs}
// Copy build/ha-repo/ready into Home Assistant's local_apps folder, or publish build/ha-repo as a git repository.
// Usage: node scripts/build-ha.mjs [--no-build]
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, statSync, unlinkSync, existsSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'homeassistant');
const out = join(root, 'build', 'ha-repo');
const app = join(out, 'ready', 'app');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

if (!process.argv.includes('--no-build')) {
  const r = spawnSync(process.execPath, [join(root, 'node_modules', 'vite', 'bin', 'vite.js'), 'build'], { cwd: root, stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status || 1);
}
if (!existsSync(join(root, 'dist', 'index.html'))) { console.error('dist/ is missing: run npm run build first.'); process.exit(1); }

const files = (dir) => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? files(p) : [p]; });
/** Copy src into dst and delete files in dst that no longer exist in src (files only, never folders). */
function mirror(from, to) {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
  for (const f of files(to)) if (!existsSync(join(from, relative(to, f)))) unlinkSync(f);
}

mkdirSync(out, { recursive: true });
cpSync(join(src, 'repository.yaml'), join(out, 'repository.yaml'));
for (const n of ['Dockerfile', 'DOCS.md', 'README.md', 'CHANGELOG.md', 'icon.png', 'logo.png']) cpSync(join(src, 'ready', n), join(out, 'ready', n));
mirror(join(src, 'ready', 'translations'), join(out, 'ready', 'translations'));
// Keep the app version in step with package.json.
writeFileSync(join(out, 'ready', 'config.yaml'), readFileSync(join(src, 'ready', 'config.yaml'), 'utf8').replace(/^version: .*$/m, `version: "${pkg.version}"`));

mirror(join(root, 'server'), join(app, 'server'));
mirror(join(root, 'dist'), join(app, 'dist'));
for (const n of ['package.json', 'package-lock.json']) cpSync(join(root, n), join(app, n));
cpSync(join(src, 'ready', 'ha-start.mjs'), join(app, 'ha-start.mjs'));

console.log(`\nHome Assistant app v${pkg.version} assembled in ${relative(root, out)}/`);
console.log('  Local install: copy build/ha-repo/ready to the "local_apps" share as local_apps/ready, then reload the app store.');
