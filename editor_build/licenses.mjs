// Copy the notices for the locked runtime dependencies.
import {readFileSync, writeFileSync, existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, resolve} from 'node:path';
const root = dirname(fileURLToPath(import.meta.url));
const lock = JSON.parse(readFileSync(resolve(root, 'package-lock.json'), 'utf8'));
const notices = ['CodeMirror 6 and bundled runtime dependency licenses.\n'];
for (const [directory, metadata] of Object.entries(lock.packages)) {
  if (!directory || metadata.dev) continue;
  const filename = ['LICENSE', 'LICENSE.md', 'LICENSE.txt'].map(name => resolve(root, directory, name)).find(existsSync);
  if (!filename) throw new Error(`The license file is missing: ${directory}`);
  notices.push(`${directory.replace('node_modules/', '')} ${metadata.version}\n\n${readFileSync(filename, 'utf8').trim()}\n`);
}
writeFileSync(resolve(root, '../src/licenses/CodeMirror6-MIT.txt'), notices.join('\n---\n\n'));
