import assert from 'node:assert/strict';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { basename, isAbsolute, join, resolve } from 'node:path';
import { mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { installedFile } from './dsh.mjs';

// Run only in the temporary test checkout. Both processes can write fixtures, not plugin assets.
const root = resolve(process.argv[3]);
assert.equal(root, process.cwd());
assert.equal(root, process.env.DSH_WORKSPACE);
assert.equal(process.permission.has('fs.write', fileURLToPath(new URL('../assets/', import.meta.url))), false);
const { apply, Config } = await import('../index.js');
const { validateJsonSchemaValue } = await import('@deepseek-ai/dsh-tools');
const svg = (color) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${color}"/></svg>`);
const history = join(root, 'result.json');
const dir = (id) => join(root, id, '层 #1', '100%20 +&', 'deep', 'out');
let tool;
apply({ effect: (fn) => fn(), tools: { register: (definition) => { tool = definition; return () => {}; } } },
  Config({ secret: 'test', apiUrl: 'https://offline.invalid/v1', fileNameFormat: 'poster..v1' }));

let requests = 0;
let pending;
globalThis.fetch = async (_url, init) => {
  requests++;
  const { prompt: color } = JSON.parse(init.body);
  if (pending) {
    pending.received.resolve();
    await pending.release.promise;
  }
  return Response.json({ data: [{ b64_json: svg(color).toString('base64') }] });
};

async function generate(id, color) {
  const args = { prompt: color, format: 'svg', location: dir(id) };
  const result = await tool.execute(args, { signal: new AbortController().signal, agent: { session: { header: { cwd: join(root, id) } } } });
  assert.deepEqual(validateJsonSchemaValue(tool.output.schema, result, 'output'), []);
  const meta = JSON.parse(JSON.stringify(tool.output.presentationMeta(args, result)));
  assert.equal(meta.images[0].path, join(dir(id), 'poster..v1.svg'));
  assert.deepEqual(Object.keys(meta.images[0]).sort(), ['bytes', 'mime', 'path']);
  return meta;
}

if (process.argv[2] === '--prepare') {
  await writeFile(history, JSON.stringify(await generate('A', 'red')), { flag: 'wx' });
  assert.equal(requests, 1);
  console.log('ok   process 1 saved A and serialized only presentationMeta without viewing it');
}

// Exercise DSH's installed /api/file handler, not a plugin route or a network listener.
// Only the filesystem provider is a fixture. No session data or real gateway is involved.
const paths = installedFile('dsh-util-workspace-path', 'lib', 'index.js');
const controller = installedFile('dsh-api-session-controller', 'lib', 'types', 'media-references.js');
const fileMediaUrl = paths && (await import(paths)).fileMediaUrl;
const SessionMediaReferences = controller && (await import(controller)).SessionMediaReferences;

async function media(src, maxImageBytes = 50 * 1024 * 1024) {
  const url = new URL(src);
  const path = url.searchParams.get('path');
  assert.equal(url.pathname, '/apps/dsh/api/file');
  assert.ok(isAbsolute(path) && path.startsWith(root));
  assert.ok(url.searchParams.get('load') && !url.searchParams.has('v'));
  if (!SessionMediaReferences) return readFile(path);
  let get;
  SessionMediaReferences.apply({
    effect: (fn) => fn(),
    connection: { fetch: { register: (route) => { get = route.fetch; return () => {}; } } },
    attachments: { imageLimits: { maxImageBytes } },
    fs: {
      resolve: async (requested) => { assert.equal(requested, path); return { displayPath: path }; },
      stat: async () => {
        try {
          const info = await stat(path, { bigint: true });
          return { type: 'file', size: Number(info.size), version: String(info.mtimeNs) };
        } catch (error) {
          if (error.code !== 'ENOENT') throw error;
        }
      },
      readBytes: ({ displayPath }) => readFile(displayPath),
    },
  });
  const first = await get(new Request(src));
  if (first.status !== 302) throw new Error(`media HTTP ${first.status}`);
  const versioned = new URL(first.headers.get('location'), src);
  assert.equal(versioned.searchParams.get('path'), path);
  assert.ok(versioned.searchParams.get('v'));
  const response = await get(new Request(versioned));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'image/svg+xml');
  return Buffer.from(await response.arrayBuffer());
}

export async function runReplayChecks({ check, renderCard, previews, walk, setLocale }) {
  if (!fileMediaUrl || !SessionMediaReferences) {
    console.log('NOTE: installed DSH fileMediaUrl or SessionMediaReferences unavailable; only path and disk checks for missing modules.');
  }
  const b = await generate('B', 'tan');
  const a = JSON.parse(await readFile(history, 'utf8'));
  const props = (sessionId, meta, openFile) => ({ sessionId, callId: 'call-1', phase: 'result', block: { call: null, meta }, openFile });
  const all = (tree, type) => {
    const matches = [];
    walk(tree, (node) => { if (node.type === type) matches.push(node.props); });
    return matches;
  };
  const firstView = async (id, meta, color) => {
    const opened = [];
    const tree = renderCard(props(id, meta, (path) => opened.push(path)));
    const images = all(tree, 'img');
    assert.equal(images.length, 1);
    const { src } = images[0];
    const path = meta.images[0].path;
    assert.equal(new URL(src).searchParams.get('path'), path);
    assert.deepEqual(await media(src), svg(color));
    for (const button of all(tree, 'button').filter((button) => button.title === path)) button.onClick();
    assert.deepEqual(opened, [path, path]);
    return src;
  };

  await check('T03 process 2 writes B, then replays A from disk without an index or previous GET', async () => {
    await firstView('A', a, 'red');
    await firstView('B', b, 'tan');
    assert.equal(requests, 1);
  });

  await check('T06 the first request matches DSH fileMediaUrl including application base and literal escapes', () => {
    const original = document.baseURI;
    try {
      for (const base of [original, 'http://local.invalid:3080/', 'dsh-app://app/', 'file:///tmp/', 'about:blank']) {
        document.baseURI = base;
        for (const path of ['C:\\中文 空格\\%20#&+..png', 'z:/a+b.svg', '/tmp/AbC..v2 #2%23.gif',
          'relative.png', '//nas/share/x.png', '\\\\host\\share\\x.png', '/\\host/image.png', '/x\ny', '/x\u007f', 'C:foo']) {
          const tree = renderCard(props('test', { images: [{ path, url: '/old' }] }));
          const [img] = all(tree, 'img');
          const expected = fileMediaUrl ? fileMediaUrl(base, path) : undefined;
          if (fileMediaUrl) assert.equal(img?.src?.split('&load=')[0], expected);
          if (img) assert.equal(new URL(img.src).searchParams.get('path'), path);
          if (!img) assert.ok(!all(tree, 'button').some((button) => button.children === '重试'));
        }
      }
    } finally { document.baseURI = original; }
  });

  // Drive the existing component's transition methods directly. These are offline contracts,
  // not browser/session E2E: no DOM renderer, browser cache or real session switching here.
  function mount(preview, visible = true) {
    let observe;
    const doc = new EventTarget();
    const win = new EventTarget();
    doc.defaultView = win;
    win.IntersectionObserver = class {
      constructor(listener) { observe = listener; }
      observe() {}
      disconnect() { observe = null; }
    };
    preview.setState = (update, done) => {
      const change = typeof update === 'function' ? update(preview.state) : update;
      if (change) Object.assign(preview.state, change);
      done?.();
    };
    preview.setFrame({ ownerDocument: doc });
    preview.componentDidMount();
    const view = (...entries) => observe(entries.map((on) => ({ isIntersecting: on, intersectionRatio: on ? 1 : 0 })));
    const image = () => all(preview.render(), 'img')[0];
    const button = (label) => all(preview.render(), 'button').find((item) => item.children === label);
    const close = () => {
      preview.componentWillUnmount();
      assert.equal(observe, null);
      assert.equal(preview.timer, null);
    };
    view(visible);
    return { view, doc, win, image, button, close, preview };
  }

  for (const mode of ['remount', 'hidden']) {
    await check(`C01 ${mode}: generation finishes while away; first result needs no previous state`, async () => {
      const start = requests;
      const sessionId = `switch-${mode}`;
      pending = { received: Promise.withResolvers(), release: Promise.withResolvers() };
      const generation = generate(sessionId, 'blue');
      await pending.received.promise;
      const running = renderCard({ sessionId, callId: 'call-1', phase: 'start', block: {} });
      assert.match(JSON.stringify(running), /生成中/);
      pending.release.resolve();
      pending = null;
      const result = await generation;
      if (mode === 'remount') await firstView(sessionId, result, 'blue');
      else {
        renderCard(props(sessionId, result));
        const item = mount(previews[0], false);
        const src = item.image().src;
        assert.equal(item.preview.timer, undefined);
        item.view(true);
        assert.equal(item.image().src, src);
        assert.deepEqual(await media(src), svg('blue'));
        item.image().onLoad();
        assert.equal(item.preview.state.status, 'ready');
        item.close();
      }
      assert.equal(requests, start + 1);
    });

    await check(`C02 ${mode}: an interrupted load cannot overwrite the current preview`, async () => {
      renderCard(props('A', a));
      let item = mount(previews[0]);
      const old = item.image();
      if (mode === 'remount') {
        item.close();
        renderCard(props('A', a));
        item = mount(previews[0]);
        assert.notEqual(item.image().src, old.src);
        old.onError();
      } else {
        item.view(false, true);
        assert.equal(item.image().src, old.src);
      }
      assert.equal(item.preview.state.status, 'loading');
      assert.deepEqual(await media(item.image().src), svg('red'));
      item.image().onLoad();
      old.onError();
      assert.equal(item.preview.state.status, 'ready');
      assert.equal(item.preview.autoRetried, false);
      item.close();
    });

    await check(`C03 ${mode}: shown images survive repeated returns without retry or regeneration`, async () => {
      const before = requests;
      const opened = [];
      const card = props('A', a, (path) => opened.push(path));
      renderCard(card);
      let item = mount(previews[0]);
      item.image().onLoad();
      for (let i = 0; i < 3; i++) {
        const src = item.image().src;
        if (mode === 'remount') {
          item.close();
          renderCard(card);
          item = mount(previews[0]);
          assert.notEqual(item.image().src, src);
          assert.deepEqual(await media(item.image().src), svg('red'));
          item.image().onLoad();
        } else {
          item.view(false, true);
          assert.equal(item.image().src, src);
        }
        assert.equal(item.preview.state.status, 'ready');
        item.button('poster..v1.svg').onClick();
        assert.equal(opened.at(-1), a.images[0].path);
      }
      assert.equal(requests, before);
      item.close();
    });
  }

  await check('S02/T04 parallel child results: same name, distinct bytes and sidebar targets in either order', async () => {
    const [left, right] = await Promise.all([generate('left', 'pink'), generate('right', 'teal')]);
    assert.equal(basename(left.images[0].path), basename(right.images[0].path));
    assert.notEqual(left.images[0].path, right.images[0].path);
    for (const [id, meta, color] of [['right', right, 'teal'], ['left', left, 'pink'], ['left', left, 'pink'], ['right', right, 'teal']]) {
      await firstView(id, meta, color);
    }
  });

  await check('a reused card keys each original position by session, call and native path', () => {
    const keys = (id, callId, path = '/tmp/a.png') => {
      renderCard({ ...props(id, { images: [{ path }, {}, { path }] }), callId });
      return previews.map((item) => item.props.key);
    };
    const first = keys('A', 'call');
    assert.deepEqual(first, keys('A', 'call'));
    assert.notEqual(first[0], first[1]);
    assert.notDeepEqual(first, keys('B', 'call'));
    assert.notDeepEqual(first, keys('A', 'another'));
    assert.notDeepEqual(first, keys('A', 'call', '/other/a.png'));
  });

  await check('only the latest copy shows success and the notice expires', async () => {
    const original = navigator.clipboard;
    mock.timers.enable({ apis: ['setTimeout'] });
    renderCard(props('batch', { images: [...a.images, ...b.images] }));
    const items = previews.map(preview => mount(preview));
    try {
      navigator.clipboard = { writeText: async () => {} };
      for (const item of items) await item.button('复制路径').onClick();
      assert.deepEqual(items.map(item => item.preview.state.notice), [null, 'copied']);
      mock.timers.tick(2000);
      assert.equal(items[1].preview.state.notice, null);
    } finally {
      for (const item of items) item.close();
      navigator.clipboard = original;
      mock.timers.reset();
    }
  });

  for (const late of ['success', 'failure', 'unmounted']) {
    await check(`a late clipboard ${late} cannot override the last clicked image`, async () => {
      const original = navigator.clipboard;
      const older = Promise.withResolvers();
      renderCard(props('batch', { images: [...a.images, ...b.images] }));
      const [first, second] = previews.map(preview => mount(preview));
      try {
        navigator.clipboard = { writeText: path => path === a.images[0].path ? older.promise : Promise.resolve() };
        const pendingCopy = first.button('复制路径').onClick();
        if (late === 'unmounted') first.close();
        await second.button('复制路径').onClick();
        if (late === 'failure') older.reject(new Error('denied'));
        else older.resolve();
        await pendingCopy;
        assert.equal(second.preview.state.notice, 'copied');
        assert.equal(first.preview.state.notice, null);
      } finally {
        if (first.preview.active) first.close();
        second.close();
        navigator.clipboard = original;
      }
    });
  }

  await check('a slow folder failure does not replace the manual copy field, or vice versa', async () => {
    const original = navigator.clipboard;
    renderCard(props('A', a));
    const item = mount(previews[0]);
    try {
      const folder = Promise.withResolvers();
      item.preview.props.revealImage = () => folder.promise;
      const opening = item.button('打开文件夹').onClick();
      navigator.clipboard = undefined;
      await item.button('复制路径').onClick();
      folder.resolve('folderFailed');
      await opening;
      assert.equal(item.preview.state.openingFolder, false);
      assert.equal(all(item.preview.render(), 'input')[0]?.value, a.images[0].path);

      const clipboard = Promise.withResolvers();
      navigator.clipboard = { writeText: () => clipboard.promise };
      const copying = item.button('复制路径').onClick();
      await item.button('打开文件夹').onClick();
      clipboard.resolve();
      await copying;
      assert.equal(item.preview.state.notice, 'folderFailed');
    } finally {
      navigator.clipboard = original;
      item.close();
    }
  });

  await check('reattaching the same preview drops a cancelled folder request and ignores its old copy', async () => {
    const original = navigator.clipboard;
    const clipboard = Promise.withResolvers();
    const folder = Promise.withResolvers();
    renderCard(props('A', a));
    const preview = previews[0];
    let item = mount(preview);
    try {
      preview.props.revealImage = () => folder.promise;
      const opening = item.button('打开文件夹').onClick();
      navigator.clipboard = { writeText: () => clipboard.promise };
      const copying = item.button('复制路径').onClick();
      item.close();
      item = mount(preview);
      folder.resolve('folderFailed');
      clipboard.resolve();
      await Promise.all([opening, copying]);
      assert.ok(item.button('打开文件夹').onClick);
      assert.equal(preview.state.notice, null);
    } finally {
      navigator.clipboard = original;
      item.close();
    }
  });

  await check('reattaching keeps a completed manual copy field while clearing an older folder request', async () => {
    const original = navigator.clipboard;
    const folder = Promise.withResolvers();
    renderCard(props('A', a));
    const preview = previews[0];
    let item = mount(preview);
    try {
      preview.props.revealImage = () => folder.promise;
      const opening = item.button('打开文件夹').onClick();
      navigator.clipboard = undefined;
      await item.button('复制路径').onClick();
      assert.equal(preview.state.notice, 'copyManually');
      item.close();
      item = mount(preview);
      folder.resolve('folderFailed');
      await opening;
      assert.ok(item.button('打开文件夹').onClick);
      assert.equal(all(preview.render(), 'input')[0]?.value, a.images[0].path);
    } finally {
      navigator.clipboard = original;
      item.close();
    }
  });

  await check('copy and sidebar actions retain the original path after a preview failure', async () => {
    const opened = [];
    const copied = [];
    renderCard(props('B', b, (path) => opened.push(path)));
    const item = mount(previews[0]);
    const original = navigator.clipboard;
    try {
      item.image().onError();
      assert.equal(item.button('打开'), undefined);
      item.button(basename(b.images[0].path)).onClick();
      assert.ok(item.button('打开文件夹') && item.button('重试'));
      assert.deepEqual(opened, [b.images[0].path]);
      navigator.clipboard = { writeText: async (path) => copied.push(path) };
      await item.button('复制路径').onClick();
      assert.deepEqual(copied, opened);
      navigator.clipboard = undefined;
      await item.button('复制路径').onClick();
      const [field] = all(item.preview.render(), 'input');
      assert.ok(field.readOnly);
      assert.equal(field.value, opened[0]);
      item.button('重试').onClick();
      assert.equal(all(item.preview.render(), 'input')[0]?.value, opened[0]);
    } finally {
      navigator.clipboard = original;
      item.close();
    }
  });

  await check('T07/T10 remount follows the file; a missing file is never replaced with a namesake', async () => {
    const path = a.images[0].path;
    assert.equal(path, join(dir('A'), 'poster..v1.svg'));
    const moved = join(dir('A'), 'moved.svg');
    const remount = () => {
      renderCard(props('A', a));
      return mount(previews[0]);
    };
    let item = remount();
    const old = item.image();
    old.onLoad();
    setLocale('en-US');
    assert.equal(item.image().src, old.src);
    assert.ok(item.button('Open folder') && !item.button('Refresh') && !item.button('Open'));
    setLocale('zh-CN');
    await writeFile(path, svg('tan'));
    assert.equal(item.button('刷新'), undefined);
    assert.equal(item.button('打开'), undefined);
    item.close();
    item = remount();
    const refreshed = item.image();
    assert.notEqual(refreshed.src, old.src);
    old.onError();
    assert.deepEqual(await media(refreshed.src), svg('tan'));
    refreshed.onLoad();
    await rename(path, moved);
    item.close();
    item = remount();
    await assert.rejects(media(item.image().src), /404|ENOENT/);
    item.image().onError();
    assert.equal(item.image(), undefined);
    assert.ok(JSON.stringify(item.preview.render()).includes(JSON.stringify(path)));
    await rename(moved, path);
    item.button('重试').onClick();
    assert.deepEqual(await media(item.image().src), svg('tan'));
    item.image().onLoad();
    assert.equal(item.preview.state.status, 'ready');
    item.close();
  });

  await check('T02/T09 ten mixed frames isolate failures and allow just one visible automatic retry', () => {
    const images = Array.from({ length: 10 }, (_, i) => ({ path: `/shots/${i}.${['png', 'jpeg', 'webp', 'gif', 'svg'][i % 5]}` }));
    renderCard(props('A', { images }));
    assert.equal(previews.length, images.length);
    const items = previews.map((preview) => mount(preview));
    const sources = items.map((item) => item.image().src);
    const [failed, ...others] = items;
    for (const item of others) item.image().onLoad();
    failed.image().onError();
    failed.view(false);
    failed.win.dispatchEvent(new Event('online'));
    assert.ok(!failed.image());
    failed.view(true);
    const retry = failed.image();
    assert.notEqual(retry.src, sources[0]);
    retry.onError();
    failed.win.dispatchEvent(new Event('pageshow'));
    failed.win.dispatchEvent(new Event('online'));
    failed.view(false, true);
    assert.ok(!failed.image() && failed.button('重试'));
    assert.deepEqual(others.map((item) => item.image().src), sources.slice(1));
    for (const item of items) item.close();
  });

  await check('T02 the slow hint waits for 15 visible seconds and accepts late success', () => {
    let now = 0;
    mock.timers.enable({ apis: ['setTimeout'] });
    mock.method(performance, 'now', () => now);
    const tick = (ms) => { now += ms; mock.timers.tick(ms); };
    try {
      renderCard(props('A', a));
      const item = mount(previews[0], false);
      tick(60000);
      assert.equal(item.preview.state.status, 'loading');
      item.view(true);
      tick(9000);
      item.doc.hidden = true;
      item.doc.dispatchEvent(new Event('visibilitychange'));
      tick(60000);
      item.doc.hidden = false;
      item.doc.dispatchEvent(new Event('visibilitychange'));
      tick(5999);
      assert.equal(item.preview.state.status, 'loading');
      tick(1);
      assert.equal(item.preview.state.status, 'slow');
      assert.ok(item.button('重试'));
      item.image().onLoad();
      assert.equal(item.preview.state.status, 'ready');
      item.close();
    } finally {
      mock.timers.reset();
      mock.restoreAll();
    }
  });

  await check('T02 a visible image recovers when browser completion events were missed', () => {
    renderCard(props('A', a));
    const item = mount(previews[0]);
    const before = item.image().src;
    item.preview.image = { complete: true, naturalWidth: 0, getAttribute: () => before };
    item.win.dispatchEvent(new Event('pageshow'));
    assert.notEqual(item.image().src, before);
    const restored = item.image().src;
    item.preview.image = { complete: true, naturalWidth: 8, getAttribute: () => restored };
    item.view(false, true);
    assert.equal(item.preview.state.status, 'ready');
    assert.equal(item.image().src, restored);
    item.close();
  });

  if (SessionMediaReferences) await check('T11 installed DSH handler returns 302 → 200 at its byte limit and 413 above', async () => {
    const src = await firstView('B', b, 'tan');
    const bytes = svg('tan');
    assert.deepEqual(await media(src, bytes.length), bytes);
    await assert.rejects(media(src, bytes.length - 1), /413/);
  });
}
