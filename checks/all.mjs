import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packageRoots } from './dsh.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));
const temp = await mkdtemp(join(tmpdir(), 'image-gen-check-'));
const installed = join(temp, 'installed');
const plugin = join(temp, 'test-plugin');
const workspace = join(temp, 'workspace');
const files = ['package.json', 'client.js', 'index.js'];
const suites = ['host.mjs', 'client.mjs', 'live.mjs', 'pressure.mjs'];

try {
  // Copy only source, never an installation's assets, settings, images or index.
  await mkdir(join(installed, 'assets'), { recursive: true });
  const sentinel = join(installed, 'assets', 'served-index.json');
  const original = '{"sentinel":"do-not-touch"}\n';
  await writeFile(sentinel, original, { flag: 'wx' });
  await mkdir(join(plugin, 'checks'), { recursive: true });
  await mkdir(join(plugin, 'assets'));
  await mkdir(workspace);
  for (const file of files) {
    await copyFile(join(source, file), join(installed, file));
    await copyFile(join(installed, file), join(plugin, file));
  }
  for (const file of [...suites, 'dsh.mjs', 'replay.mjs']) {
    await copyFile(join(source, 'checks', file), join(plugin, 'checks', file));
  }

  const env = { ...process.env, DSH_PACKAGE_ROOT: packageRoots[0], DSH_WORKSPACE: workspace,
    TMPDIR: workspace, TMP: workspace, TEMP: workspace };
  const run = (file, args = [], params = []) => {
    const result = spawnSync(process.execPath, [...args, join(plugin, 'checks', file), ...params], {
      env, cwd: workspace, stdio: 'inherit', timeout: 120000,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) process.exitCode = 1;
  };
  // The first process exits without reading A. The second writes B before replaying A.
  // In both, even the disposable plugin directory is read-only to Node.
  const restricted = ['--permission', '--allow-fs-read=*', `--allow-fs-write=${workspace}`];
  run('replay.mjs', restricted, ['--prepare', workspace]);
  for (const file of suites) {
    if (file === 'client.mjs') run(file, restricted, ['--replay', workspace]);
    // Simulate V8 falling back to unoptimized RegExp code in a busy Host.
    else if (file === 'live.mjs') run(file, ['--no-regexp-optimization']);
    else run(file);
  }
  assert.equal(await readFile(sentinel, 'utf8'), original);
  assert.deepEqual(await readdir(join(plugin, 'assets')), []);
  console.log('ok   isolated self-check left the installed index intact and created no new index');
} finally {
  assert.equal(dirname(resolve(temp)), resolve(tmpdir()));
  await rm(temp, { recursive: true, force: true });
}
