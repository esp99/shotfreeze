// Which licences the app may use, and how the notices are put together. Pure logic, with tests.

/** Licences that allow use in an MIT program that is passed on together with its notices. */
const ALLOWED = new Set([
  '0BSD', 'Apache-2.0', 'Apache-2.0 WITH LLVM-exception', 'BSD-2-Clause', 'BSD-3-Clause', 'BSL-1.0', 'CC0-1.0', 'ISC',
  'MIT', 'MIT-0', 'MPL-2.0', 'Unicode-3.0', 'Unlicense', 'Zlib',
]);

/**
 * Whether a package's licence expression, such as "(MIT OR Apache-2.0) AND Unicode-3.0", can be
 * met with allowed licences: one side of every OR, both sides of every AND. Older packages
 * write "/" for OR. Anything that is not understood counts as not allowed.
 */
export function isAllowed(expression) {
  const words = (expression ?? '').replaceAll('/', ' OR ').replace(/[()]/g, ' $& ').trim().split(/\s+/);
  let at = 0;
  const part = () => {
    if (words[at] === '(') {
      at++;
      const inside = either();
      return words[at++] === ')' && inside;
    }
    let name = words[at++];
    if (words[at] === 'WITH') name = `${name} WITH ${words[(at += 2) - 1]}`;
    return ALLOWED.has(name);
  };
  const both = () => {
    let allowed = part();
    while (words[at] === 'AND') {
      at++;
      allowed = part() && allowed;
    }
    return allowed;
  };
  const either = () => {
    let allowed = both();
    while (words[at] === 'OR') {
      at++;
      allowed = both() || allowed;
    }
    return allowed;
  };
  return either() && at === words.length;
}

const LINE = '='.repeat(80);
const nameOf = ({ name, version }) => `${name} ${version}`;

/**
 * The text of the notices. A package is `{ name, version, licence, source, texts }`, where
 * `source` is the address of its source code. A text that several packages share, which is
 * common for Apache-2.0, appears once with all their names.
 */
export function notices(appLicence, packages) {
  const users = new Map();
  for (const each of packages) {
    for (const text of each.texts) {
      const key = text.replace(/\s+/g, ' ').trim();
      const entry = users.get(key) ?? { text: text.replaceAll('\r\n', '\n').trim(), names: new Set() };
      entry.names.add(nameOf(each));
      users.set(key, entry);
    }
  }
  const mpl = packages.filter((each) => /MPL-2\.0/.test(each.licence));
  return [
    'Shotfreeze',
    '',
    appLicence.trim(),
    '',
    LINE,
    'Shotfreeze contains the software listed here. The licence texts follow after the list.',
    'The notices of the Rust standard library are in rust-standard-library.html.',
    '',
    ...packages.map((each) => `${nameOf(each)}: ${each.licence}`),
    '',
    LINE,
    'These packages are under the Mozilla Public License 2.0 and are used unchanged. Their',
    'source code is available here:',
    '',
    ...mpl.map((each) => `${nameOf(each)}: ${each.source}`),
    '',
    ...[...users.values()].flatMap(({ text, names }) => [LINE, `Licence of ${[...names].join(', ')}`, '', text, '']),
  ].join('\n');
}
