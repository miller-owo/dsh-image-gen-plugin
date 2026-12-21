import { existsSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Isolated copies cannot resolve the source checkout's peers by walking up their own path.
const roots = [];
if (process.env.DSH_PACKAGE_ROOT) roots.push(resolve(process.env.DSH_PACKAGE_ROOT));
if (process.env.DSH_INSTALL_DIR) roots.push(join(process.env.DSH_INSTALL_DIR, 'node_modules', '@deepseek-ai'));
const require = createRequire(import.meta.url);
for (const name of ['dsh-tools', 'schemastery']) {
  try {
    roots.push(dirname(dirname(require.resolve(`@deepseek-ai/${name}/package.json`))));
  } catch { /* Optional local peer. */ }
}
if (process.env.APPDATA) roots.push(join(process.env.APPDATA, 'npm', 'node_modules', '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai'));
export const packageRoots = [...new Set(roots)].filter((dir) => existsSync(dir));
export function installedFile(...parts) {
  const path = packageRoots.map((dir) => join(dir, ...parts)).find(existsSync);
  return path && pathToFileURL(path).href;
}

const peers = new Map([
  ['@deepseek-ai/dsh-tools', installedFile('dsh-tools', 'lib', 'index.js')],
  ['@deepseek-ai/schemastery', installedFile('schemastery', 'lib', 'index.mjs')],
]);
registerHooks({
  resolve(specifier, context, next) {
    if (!peers.has(specifier)) return next(specifier, context);
    const url = peers.get(specifier);
    if (!url) throw new Error(`Could not resolve ${specifier}; set DSH_PACKAGE_ROOT to a DSH @deepseek-ai directory.`);
    return { url, shortCircuit: true };
  },
});
