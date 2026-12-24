// Writes the licence notices of everything that ends up in the program, for the installer.
// Usage: node scripts/licence-notices.mjs <output folder>
//
// `build-release.ps1` runs this before the build. It fails, and so stops the build, when a
// dependency has a licence that is not in `licence-rules.mjs` or comes without its text.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isAllowed, notices } from './licence-rules.mjs';

const repository = path.resolve(import.meta.dirname, '..');
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8');
const ownText = (name) => read(import.meta.dirname, 'licence-texts', name);

// Packages published without their licence text. The texts come from the projects' own
// repositories; where another package of the same project has the text, that one is used.
const TEXT_FROM_PACKAGE = { 'alloc-stdlib': 'alloc-no-stdlib', 'clipboard-win': 'error-code', selectors: 'cssparser' };
const TEXT_FROM_FILE = {
  'webview2-com': ['webview2-rs.txt'],
  'webview2-com-macros': ['webview2-rs.txt'],
  // Contains Microsoft's WebView2 loader, which becomes a part of the program.
  'webview2-com-sys': ['webview2-rs.txt', 'webview2-sdk.txt'],
};

function licenceTexts(folder) {
  const names = fs.readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name);
  return names.filter((name) => /^(licen[cs]e|copying|copyright|notice|unlicense)/i.test(name)).map((name) => read(folder, name));
}

/** The Rust packages the program is built from, for Windows, without those only for tests or build scripts. */
function rustPackages() {
  const command = ['metadata', '--format-version', '1', '--locked', '--filter-platform', 'x86_64-pc-windows-msvc'];
  const metadata = JSON.parse(execFileSync('cargo', command, { cwd: path.join(repository, 'src-tauri'), maxBuffer: 1 << 28 }));
  const packages = new Map(metadata.packages.map((each) => [each.id, each]));
  const nodes = new Map(metadata.resolve.nodes.map((node) => [node.id, node]));
  const used = new Set([metadata.resolve.root]);
  // A Set can grow while it is being walked through; the new entries get their turn.
  for (const id of used) {
    for (const { pkg, dep_kinds: kinds } of nodes.get(id).deps) {
      if (kinds.some(({ kind }) => kind === null)) used.add(pkg);
    }
  }
  used.delete(metadata.resolve.root);
  return [...used].map((id) => packages.get(id)).map(({ name, version, license, manifest_path: manifest }) => ({
    name,
    version,
    licence: license,
    source: `https://crates.io/crates/${name}/${version}`,
    texts: licenceTexts(path.dirname(manifest)),
  }));
}

/** The npm packages the pages are built from, without the build tools. */
function npmPackages() {
  const { packages } = JSON.parse(read(repository, 'package-lock.json'));
  return Object.entries(packages).filter(([folder, { dev }]) => folder !== '' && !dev).map(([folder, { version, license }]) => ({
    name: folder.replace(/^.*node_modules\//, ''),
    version,
    licence: license,
    source: `https://www.npmjs.com/package/${folder.replace(/^.*node_modules\//, '')}/v/${version}`,
    texts: licenceTexts(path.join(repository, folder)),
  }));
}

const output = process.argv[2];
if (!output) throw new Error('Usage: node scripts/licence-notices.mjs <output folder>');
const packages = [...rustPackages(), ...npmPackages()].sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'));
const problems = [];
for (const each of packages) {
  if (TEXT_FROM_FILE[each.name]) each.texts.push(...TEXT_FROM_FILE[each.name].map(ownText));
  else if (each.texts.length === 0) each.texts = packages.find(({ name }) => name === TEXT_FROM_PACKAGE[each.name])?.texts ?? [];
  if (!isAllowed(each.licence)) problems.push(`${each.name} ${each.version}: the licence "${each.licence}" is not in scripts/licence-rules.mjs`);
  if (each.texts.length === 0) problems.push(`${each.name} ${each.version}: no licence text found (see scripts/licence-notices.mjs)`);
}
if (problems.length > 0) {
  console.error(`Check these licences before passing the program on:\n${problems.join('\n')}`);
  process.exit(1);
}

fs.mkdirSync(output, { recursive: true });
fs.writeFileSync(path.join(output, 'THIRD-PARTY-NOTICES.txt'), notices(read(repository, 'LICENSE'), packages));
const rust = execFileSync('rustc', ['--print', 'sysroot'], { encoding: 'utf8' }).trim();
fs.copyFileSync(path.join(rust, 'share/doc/rust/COPYRIGHT-library.html'), path.join(output, 'rust-standard-library.html'));
console.log(`Licence notices of ${packages.length} packages written to ${output}`);
