import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { mock } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import './dsh.mjs';

const { apply, Config } = await import('../index.js');
const { deflateSync } = await import('node:zlib');
const { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } = await import('node:fs/promises');

const results = [];
const check = async (label, fn) => {
  try {
    await fn();
    results.push(`ok   ${label}`);
  } catch (error) {
    results.push(`FAIL ${label}: ${error.message}`);
  }
};

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function tinyPng({ width = 8, height = 8, alpha = false, fill = 0x40, level } = {}) {
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * (alpha ? 4 : 3), fill)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = alpha ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const png = tinyPng();
const outputDir = await mkdtemp(join(tmpdir(), 'dsh-image-gen-'));

const requests = [];
globalThis.fetch = async (url, init) => {
  requests.push({ url, init });
  if (init?.headers?.authorization !== 'Bearer sk-test') {
    return new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 });
  }
  return new Response(
    JSON.stringify({ data: [{ b64_json: png.toString('base64') }, { b64_json: png.toString('base64') }], usage: { total_tokens: 42 } }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
};

let registered;
const fakeCtx = {
  effect: (fn) => fn(),
  tools: { register: (definition) => ((registered = definition), () => {}) },
};

const applyPlugin = (config) => apply(fakeCtx, config);

applyPlugin(Config({ secret: 'sk-test', outputDir, count: 2 }));

const execution = (workspace, signal = new AbortController().signal) => ({
  signal,
  agent: workspace ? { session: { header: { cwd: workspace } } } : undefined,
});

let captured;
const capture = async (params, exec) => {
  const before = requests.length;
  const value = await registered.execute(params, exec);
  captured = requests[before];
  return value;
};

const frame = { b64_json: png.toString('base64') };
async function withGateway(override, test, config = {}) {
  const previous = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return override ? override(init) : Response.json({ data: [frame] });
  };
  const dir = await mkdtemp(join(tmpdir(), 'image-call-'));
  try {
    applyPlugin(Config({ secret: 'sk-test', outputDir: dir, ...config }));
    await test(dir, calls);
  } finally {
    globalThis.fetch = previous;
    await rm(dir, { recursive: true, force: true });
  }
}

await check('a call writes every returned image to the configured directory', async () => {
  const value = await capture(
    { prompt: 'a corgi in a hat', resolution: '1536x1024', background: 'transparent' },
    execution(),
  );
  if (value.returned !== 2) throw new Error(`returned ${value.returned}`);
  if (value.usageTokens !== 42) throw new Error(`usage ${value.usageTokens}`);
  if (value.savedTo !== outputDir) throw new Error(`savedTo was ${value.savedTo}`);
  for (const image of value.images) {
    const info = await stat(image.path);
    if (info.size !== png.byteLength) throw new Error(`${image.path} holds ${info.size} bytes`);
    assert.ok(isAbsolute(image.path) && !('url' in image));
    assert.deepEqual(await readFile(image.path), png);
    if (image.mime !== 'image/png') throw new Error(image.mime);
  }
  const meta = JSON.parse(JSON.stringify(registered.output.presentationMeta({}, value)));
  assert.equal(meta.previewVersion, 2);
  assert.equal(meta.savedTo, outputDir);
  assert.deepEqual(meta.images, value.images.map(({ path, bytes, mime }) => ({ path, bytes, mime })));
});

await check('relative location resolves against the session even when an output directory is configured', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-image-gen-ws-'));
  const value = await registered.execute(
    { prompt: 'a product shot', location: 'assets/covers' },
    execution(workspace),
  );
  const expected = join(workspace, 'assets', 'covers');
  if (value.savedTo !== expected) throw new Error(`savedTo was ${value.savedTo}`);
  for (const image of value.images) {
    if (!image.path.startsWith(expected)) throw new Error(`${image.path} is not under ${expected}`);
    const info = await stat(image.path);
    if (info.size !== png.byteLength) throw new Error(`${image.path} holds ${info.size} bytes`);
  }

  await rm(workspace, { recursive: true, force: true });
});

await check('an absolute location is taken as given', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-image-gen-ws-'));
  const target = await mkdtemp(join(tmpdir(), 'dsh-image-gen-abs-'));
  const value = await registered.execute({ prompt: 'x', location: target }, execution(workspace));
  if (value.savedTo !== target) throw new Error(`savedTo was ${value.savedTo}`);
  if (!value.images[0].path.startsWith(target)) throw new Error(`landed at ${value.images[0].path}`);
  await rm(workspace, { recursive: true, force: true });
  await rm(target, { recursive: true, force: true });
});

await check('base64 decodes into the image the bytes actually are', async () => {
  const { decodeImage } = await import('../index.js');
  const payload = decodeImage(png.toString('base64'), 'Image 1');
  if (payload.bytes.byteLength !== png.byteLength) throw new Error(`decoded ${payload.bytes.byteLength} bytes`);
  if (payload.format !== 'png') throw new Error(payload.format);
  if (payload.mime !== 'image/png') throw new Error(payload.mime);
  if (!payload.bytes.equals(png)) throw new Error('the decoded bytes differ from the source');
});

await check('the decoder tolerates whitespace and padding but refuses anything else', async () => {
  const { decodeImage } = await import('../index.js');
  const wrapped = png.toString('base64').replace(/(.{40})/g, '$1\n');
  if (decodeImage(wrapped, 'Image 1').bytes.byteLength !== png.byteLength) {
    throw new Error('a wrapped base64 payload was refused');
  }
  const cases = [
    ['', 'without base64 data'],
    ['not base64 at all!!', 'not valid base64'],
    [Buffer.from('hello there').toString('base64'), 'did not decode to a PNG'],
  ];
  for (const [input, fragment] of cases) {
    try {
      decodeImage(input, 'Image 2');
      throw new Error(`accepted ${JSON.stringify(input)}`);
    } catch (error) {
      if (!error.message.includes(fragment)) throw error;
      if (!error.message.includes('Image 2')) throw new Error(`the label is missing from "${error.message}"`);
    }
  }
});

await check('a payload whose format disagrees with the request is filed as what it is', async () => {

  const { decodeImage } = await import('../index.js');
  const jpegBytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 0x20)]);
  const payload = decodeImage(jpegBytes.toString('base64'), 'Image 1');
  if (payload.format !== 'jpeg') throw new Error(payload.format);
  if (payload.mime !== 'image/jpeg') throw new Error(payload.mime);
});

await check('a gateway that omits revised_prompt still produces a valid tool result', async () => {

  const { validateJsonSchemaValue } = await import('@deepseek-ai/dsh-tools');
  const original = globalThis.fetch;

  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 });
  const value = await registered.execute({ prompt: 'a cat' }, execution());

  const violations = validateJsonSchemaValue(registered.output.schema, value, 'value');
  if (violations.length > 0) throw new Error(`the result fails its own declared schema: ${violations.join('; ')}`);
  if ('revisedPrompt' in value.images[0]) throw new Error('a missing revised_prompt left a key behind');
  if (value.images[0].bytes !== png.byteLength) throw new Error('the image did not survive');

  globalThis.fetch = async () =>
    new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64'), revised_prompt: 'a cat, restated' }] }), {
      status: 200,
    });
  const withField = await registered.execute({ prompt: 'a cat' }, execution());
  const withViolations = validateJsonSchemaValue(registered.output.schema, withField, 'value');
  if (withViolations.length > 0) throw new Error(withViolations.join('; '));
  if (withField.images[0].revisedPrompt !== 'a cat, restated') throw new Error('the revised prompt was lost');

  globalThis.fetch = original;
});

await check('the filename pattern is configurable and every token resolves', async () => {
  const { applyNamePattern } = await import('../index.js');
  const rendered = applyNamePattern('{time}-{prompt}-{index}-{uniq}', { prompt: 'A Cat In A Hat!', index: 2 });

  if (!/^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}-a-cat-in-a-hat-2-[0-9a-f]{8}$/.test(rendered)) {
    throw new Error(`unexpected rendering: ${rendered}`);
  }
  if (applyNamePattern('{prompt}', { prompt: 'Knowledge Map, Vol 2', index: 1 }) !== 'knowledge-map-vol-2') {
    throw new Error('the prompt token did not slugify');
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(applyNamePattern('{time}', { prompt: 'anything', index: 3 }))) {
    throw new Error('the time token did not render');
  }
  if (!applyNamePattern('   ', { prompt: '', index: 1 })) throw new Error('an empty pattern produced an empty name');
});

await check('the chosen pattern reaches the file on disk', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-image-gen-name-'));
  applyPlugin(Config({ secret: 'sk-test', outputDir: workspace, fileNameFormat: '{prompt}-{index}' }));
  const value = await registered.execute({ prompt: 'A Cat In A Hat!', count: 2 }, execution());
  const names = value.images.map((image) => image.path.split(/[\\/]/).pop());
  if (names[0] !== 'a-cat-in-a-hat-1.png') throw new Error(names[0]);
  if (names[1] !== 'a-cat-in-a-hat-2.png') throw new Error(names[1]);
  for (const image of value.images) {
    const info = await stat(image.path);
    if (info.size !== png.byteLength) throw new Error(`${image.path} holds ${info.size} bytes`);
  }
  await rm(workspace, { recursive: true, force: true });
});

await check('a pattern without an identity token collides safely instead of overwriting', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'dsh-image-gen-collide-'));
  applyPlugin(Config({ secret: 'sk-test', outputDir: workspace, fileNameFormat: '{prompt}' }));
  const first = await registered.execute({ prompt: 'same name' }, execution());
  const second = await registered.execute({ prompt: 'same name' }, execution());
  if (first.images[0].path === second.images[0].path) throw new Error('the second call overwrote the first');

  const firstInfo = await stat(first.images[0].path);
  const secondInfo = await stat(second.images[0].path);
  if (firstInfo.size !== png.byteLength || secondInfo.size !== png.byteLength) throw new Error('a file was damaged');
  if (!/^same-name(?:-\d+)?\.png$/.test(first.images[0].path.split(/[\\/]/).pop())) {
    throw new Error(first.images[0].path);
  }
  if (!/^same-name-\d+\.png$/.test(second.images[0].path.split(/[\\/]/).pop())) {
    throw new Error(second.images[0].path);
  }
  await rm(workspace, { recursive: true, force: true });
});

await check('the request body is exactly what the endpoint expects', () => {
  if (!captured) throw new Error('no request was captured');
  const { url, init } = captured;
  if (url !== 'https://api.openai.com/v1/images/generations') throw new Error(url);
  if (init.method !== 'POST') throw new Error(init.method);
  const body = JSON.parse(init.body);
  if (body.model !== 'gpt-image-2.6-flare') throw new Error(body.model);
  if (body.n !== 2) throw new Error(`n ${body.n}`);
  if (body.size !== '1536x1024') throw new Error(body.size);
  if (body.background !== 'transparent') throw new Error(body.background);
  if (body.quality !== 'high') throw new Error(`quality was ${body.quality}`);
  if (body.output_format !== 'png') throw new Error(body.output_format);
  if ('moderation' in body) throw new Error('moderation reached 2.5');
  if ('stream' in body) throw new Error('stream was sent');
  if ('complexity' in body) throw new Error('auto complexity was sent');
  if ('safety_identifier' in body) throw new Error('an empty safety identifier was sent');
});

await check('generation and edit paths precede the original gateway query, without a fragment', async () => {
  const base = 'https://gateway.invalid/models/a%2Fb/v1';
  const query = '?api-version=1&tag=a%2Fb&tag=z+';
  await withGateway(null, async (dir, calls) => {
    await writeFile(join(dir, 'original.png'), png);
    await registered.execute({ prompt: 'new' }, execution(dir));
    await registered.execute({ prompt: 'edit', images: ['original.png'] }, execution(dir));
    assert.deepEqual(calls.map(call => call.url), [`${base}/images/generations${query}`, `${base}/images/edits${query}`]);
    assert.equal(calls[0].init.headers.authorization, 'Bearer sk-test');
    assert.equal(JSON.parse(calls[0].init.body).model, 'example');
  }, { apiUrl: `${base}//${query}#section`, secret: ' sk-test ', model: ' example ' });
});

for (const [field, value, reason, kind = 'blank'] of [
  ['secret', ' \t ', /API key/i], ['model', '   ', /model/i], ['apiUrl', '   ', /API URL/i],
  ['apiUrl', 'not a URL?key=private-value', /API URL/i, 'malformed'],
  ['apiUrl', 'https:///v1', /API URL/i, 'missing host'],
  ['apiUrl', 'https:/gateway.invalid/v1', /API URL/i, 'missing slash'],
  ['apiUrl', 'https://gateway.\ninvalid/v1', /API URL/i, 'embedded newline'],
  ['apiUrl', 'file:///private-value', /API URL/i, 'non-HTTP'],
  ['apiUrl', 'https://user:private-value@gateway.invalid/v1', /API URL/i, 'embedded credentials'],
]) {
  await check(`invalid ${field} (${kind}) never reaches the gateway`, async () => {
    await withGateway(null, async (dir, calls) => {
      await assert.rejects(registered.execute({ prompt: 'x' }, execution(dir)), error => {
        assert.match(error.message, reason);
        assert.doesNotMatch(error.message, /private-value/);
        return true;
      });
      assert.equal(calls.length, 0);
    }, { [field]: value });
  });
}

await check('passing a source image switches the call to the edit endpoint', async () => {

  const dir = await mkdtemp(join(tmpdir(), 'dsh-edit-'));
  const sourcePath = join(dir, 'cat.png');
  await writeFile(sourcePath, png);
  const original = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir: dir }));
  const value = await registered.execute({ prompt: 'make it ginger', images: [sourcePath] }, execution());
  globalThis.fetch = original;

  if (!seen) throw new Error('no request left the plugin');
  if (!seen.url.endsWith('/images/edits')) throw new Error(seen.url);
  if (!String(seen.init.headers['content-type']).startsWith('multipart/form-data; boundary=')) {
    throw new Error(String(seen.init.headers['content-type']));
  }
  if (Buffer.isBuffer(seen.init.body) === false && !(seen.init.body instanceof Uint8Array)) {
    throw new Error('the edit body is not bytes');
  }
  const body = Buffer.from(seen.init.body);
  if (!body.includes(png)) throw new Error('the source bytes did not travel');
  if (!body.toString('latin1').includes('make it ginger')) throw new Error('the prompt did not travel');

  if (value.returned !== 1) throw new Error(`returned ${value.returned}`);
  const info = await stat(value.images[0].path);
  if (info.size !== png.byteLength) throw new Error('the edited frame was not written');
  await rm(dir, { recursive: true, force: true });
});

await check('a text-only call still reaches the generation endpoint as JSON', async () => {

  const original = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  await registered.execute({ prompt: 'a corgi' }, execution());
  globalThis.fetch = original;
  if (!seen.url.endsWith('/images/generations')) throw new Error(seen.url);
  if (seen.init.headers['content-type'] !== 'application/json') throw new Error(seen.init.headers['content-type']);
  const body = JSON.parse(seen.init.body);
  if (body.prompt !== 'a corgi') throw new Error(body.prompt);
});

await check('gif output asks for its frames and writes what came back', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-gif-'));
  const gifBytes = Buffer.concat([Buffer.from('GIF89a', 'latin1'), Buffer.alloc(48, 0x21)]);
  const original = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ data: [{ b64_json: gifBytes.toString('base64') }] }), { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir: dir }));
  const value = await registered.execute(
    { prompt: 'a paper plane looping once', format: 'gif', frames: 12, frameDurationMs: 80, resolution: '512x512' },
    execution(),
  );
  globalThis.fetch = original;

  const body = JSON.parse(seen.init.body);
  if (seen.url !== 'https://api.openai.com/v1/images/generations') throw new Error(seen.url);
  if (body.output_format !== 'gif') throw new Error(body.output_format);
  if (body.frame_count !== 12) throw new Error(`frame_count ${body.frame_count}`);
  if (body.frame_duration_ms !== 80) throw new Error(`frame_duration_ms ${body.frame_duration_ms}`);
  if ('output_compression' in body) throw new Error('gif carried output_compression');
  if (body.n !== 1) throw new Error(`n ${body.n}`);

  if (value.format !== 'gif') throw new Error(value.format);
  if (value.frames !== 12 || value.frameDurationMs !== 80) throw new Error(`${value.frames}/${value.frameDurationMs}`);
  if (!value.images[0].path.endsWith('.gif')) throw new Error(value.images[0].path);
  if (!value.images[0].mime.includes('gif')) throw new Error(value.images[0].mime);
  const info = await stat(value.images[0].path);
  if (info.size !== gifBytes.byteLength) throw new Error(`${value.images[0].path} holds ${info.size} bytes`);

  assert.deepEqual(await readFile(value.images[0].path), gifBytes);
  assert.equal(registered.output.presentationMeta({}, value).images[0].mime, 'image/gif');
  await rm(dir, { recursive: true, force: true });
});

await check('svg output writes the vector document and records its original path', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-svg-'));
  const svg = Buffer.from(
    '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="teal"/></svg>',
    'utf8',
  );
  const original = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ data: [{ b64_json: svg.toString('base64') }] }), { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir: dir }));
  const value = await registered.execute({ prompt: 'a teal dot as an editable icon', format: 'svg' }, execution());
  globalThis.fetch = original;

  const body = JSON.parse(seen.init.body);
  if (body.output_format !== 'svg') throw new Error(body.output_format);
  if (body.n !== 1) throw new Error(`svg asked for ${body.n} images`);
  if ('frame_count' in body) throw new Error('svg carried frame controls');

  if (value.format !== 'svg') throw new Error(value.format);
  if (value.frames !== undefined) throw new Error('a still vector reported frames');
  if (!value.images[0].path.endsWith('.svg')) throw new Error(value.images[0].path);
  if (value.images[0].mime !== 'image/svg+xml') throw new Error(value.images[0].mime);
  const written = await readFile(value.images[0].path);
  if (!written.equals(svg)) throw new Error('the vector document changed on the way to disk');

  assert.deepEqual(registered.output.presentationMeta({}, value).images, [
    { path: value.images[0].path, bytes: svg.length, mime: 'image/svg+xml' },
  ]);
  await rm(dir, { recursive: true, force: true });
});

await check('SVG ignores a multi-image default, not an explicit count or the next PNG default', async () => {
  await withGateway(null, async (dir, calls) => {
    const run = params => registered.execute({ prompt: 'icon', ...params }, execution(dir));
    assert.equal((await run({ format: 'svg' })).requested, 1);
    await assert.rejects(run({ format: 'svg', count: 2 }), /one image per call/);
    assert.equal((await run({ format: 'png' })).requested, 4);
    assert.deepEqual(calls.map(call => JSON.parse(call.init.body).n), [1, 4]);
  }, { count: 4 });
});

await check('a markup edit carries the overlay, the plan level, and the safety identifier', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-markup-live-'));
  const sourcePath = join(dir, 'kitchen.png');
  const overlayPath = join(dir, 'circle.png');
  const overlay = tinyPng({ alpha: true });
  await writeFile(sourcePath, png);
  await writeFile(overlayPath, overlay);

  const original = globalThis.fetch;
  let seen = null;
  globalThis.fetch = async (url, init) => {
    seen = { url, init };
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir: dir, safetyIdentifier: 'hashed-42', user: 'legacy-user' }));
  const value = await registered.execute(
    {
      prompt: 'Recolor the vase inside the circle to cobalt blue.',
      images: [sourcePath],
      markup: overlayPath,
      complexity: 'low',
    },
    execution(),
  );
  globalThis.fetch = original;

  if (!seen.url.endsWith('/images/edits')) throw new Error(seen.url);
  const body = Buffer.from(seen.init.body).toString('latin1');
  if (!body.includes('name="image"; filename="kitchen.png"')) throw new Error('the source image is missing');
  if (!body.includes('name="markup"; filename="circle.png"')) throw new Error('the markup overlay is missing');
  if (!body.includes('name="safety_identifier"\r\n\r\nhashed-42')) throw new Error('the safety identifier did not travel');
  if (body.includes('name="user"')) throw new Error('the deprecated user field was sent beside it');
  if (!body.includes('name="complexity"\r\n\r\nlow')) throw new Error('the complexity did not travel');
  if (!body.includes('Recolor the vase inside the circle')) throw new Error('the prompt did not travel');

  if (value.format !== 'png') throw new Error(value.format);
  if (value.complexity !== 'low') throw new Error(String(value.complexity));
  const info = await stat(value.images[0].path);
  if (info.size !== png.byteLength) throw new Error('the edited frame was not written');
  await rm(dir, { recursive: true, force: true });
});

await check('a missing source image fails before any request leaves', async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response('{}', { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  const message = await registered
    .execute({ prompt: 'x', images: [join(tmpdir(), 'definitely-not-here.png')] }, execution())
    .then(
      () => 'resolved',
      (error) => error.message,
    );
  globalThis.fetch = original;
  if (called) throw new Error('a request was sent for a missing source image');
  if (!/not found/i.test(message)) throw new Error(message);
});

const tinyJpeg = Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AP//Z', 'base64');
const tinyGif = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');

await check('small GIF, JPEG and WebP sources are sent unchanged, but not truncated copies', async () => {
  await withGateway(null, async (dir, calls) => {
    const images = ['small.gif', 'small.jpg', 'small.webp'];
    const bytes = [tinyGif, tinyJpeg, Buffer.from('UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA', 'base64')];
    for (const [i, image] of images.entries()) await writeFile(join(dir, image), bytes[i]);
    await registered.execute({ prompt: 'edit', images }, execution(dir));
    assert.equal(calls.length, 1);
    for (const data of bytes) {
      assert.ok(calls[0].init.body.includes(data));
      await writeFile(join(dir, 'truncated'), data.subarray(0, -2));
      await assert.rejects(registered.execute({ prompt: 'edit', images: ['truncated'] }, execution(dir)), /source image.*truncated/i);
      assert.equal(calls.length, 1);
    }
  });
});

await check('JPEG marker padding is legal, but an embedded thumbnail cannot complete a truncated main image', async () => {
  await withGateway(null, async (dir, calls) => {
    const file = join(dir, 'photo.jpg');
    const edit = () => registered.execute({ prompt: 'edit', images: [file] }, execution(dir));
    const sof = tinyJpeg.indexOf(Buffer.from([0xff, 0xc0]));
    const padded = Buffer.concat([tinyJpeg.subarray(0, sof), Buffer.from([0xff]), tinyJpeg.subarray(sof)]);
    await writeFile(file, padded);
    await edit();
    assert.ok(calls[0].init.body.includes(padded));
    const comment = Buffer.from([0xff, 0xfe, 0, tinyJpeg.length + 2]);
    await writeFile(file, Buffer.concat([tinyJpeg.subarray(0, 2), comment, tinyJpeg, tinyJpeg.subarray(2, -2)]));
    await assert.rejects(edit(), /source image/i);
    assert.equal(calls.length, 1);
  });
});

await check('a GIF trailer byte inside a data block is not the end of the file', async () => {
  await withGateway(null, async (dir, calls) => {
    const file = join(dir, 'cut.gif');
    // Start a second image and stop inside its data block, after a literal 0x3b.
    const frame = tinyGif.subarray(19, -5);
    await writeFile(file, Buffer.concat([tinyGif.subarray(0, -1), frame, Buffer.from([2, 8, 0x3b])]));
    await assert.rejects(registered.execute({ prompt: 'edit', images: [file] }, execution(dir)), /source image/i);
    assert.equal(calls.length, 0);
  });
});

await check('a GIF palette and a metadata-only WebP cannot stand in for image frames', async () => {
  await withGateway(null, async (dir, calls) => {
    const palette = Buffer.concat([tinyGif.subarray(0, 13), Buffer.from(Array.from({ length: 768 }, (_, i) => i >> 1))]);
    palette[10] = 0xf7;
    const metadata = Buffer.alloc(38);
    metadata.write('RIFF');
    metadata.writeUInt32LE(30, 4);
    metadata.write('WEBPVP8X', 8);
    metadata.writeUInt32LE(10, 16);
    metadata.write('XMP ', 30);
    for (const data of [palette, metadata]) {
      await writeFile(join(dir, 'no-frame'), data);
      await assert.rejects(registered.execute({ prompt: 'edit', images: ['no-frame'] }, execution(dir)), /source image/i);
    }
    assert.equal(calls.length, 0);
  });
});

await check('truncated edit inputs are named and refused before any upload, even after a valid source', async () => {
  await withGateway(null, async (dir, calls) => {
    await writeFile(join(dir, 'first.png'), png);
    for (const bytes of [png.subarray(0, 8), png.subarray(0, -12), Buffer.from([0xff, 0xd8, 0xff]),
      Buffer.from('GIF89a'), Buffer.from('RIFF0000WEBP')]) {
      await writeFile(join(dir, 'broken.jpg'), bytes);
      await assert.rejects(registered.execute({ prompt: 'edit', images: ['first.png', 'broken.jpg'] }, execution(dir)),
        /source image.*broken\.jpg/i);
    }
    assert.equal(calls.length, 0);
  });
});

await check('a mask without exactly one source image is refused', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-maskguard-'));
  const maskPath = join(dir, 'mask.png');
  await writeFile(maskPath, png);
  applyPlugin(Config({ secret: 'sk-test', outputDir: dir }));
  const message = await registered
    .execute({ prompt: 'x', mask: maskPath }, execution())
    .then(
      () => 'resolved',
      (error) => error.message,
    );
  if (!/exactly one source image/i.test(message)) throw new Error(message);
  await rm(dir, { recursive: true, force: true });
});

await check('edit paths use the session, never same-named files in the process or output directory', async () => {
  await withGateway(null, async (dir, calls) => {
    const session = join(dir, 'session');
    const other = join(dir, 'process');
    const source = tinyPng({ fill: 0x37 });
    const mask = tinyPng({ alpha: true, fill: 0x00 });
    const markup = tinyPng({ alpha: true, fill: 0x11 });
    await mkdir(session);
    await mkdir(other);
    for (const [name, bytes] of Object.entries({ 'source.png': source, 'mask.png': mask, 'markup.png': markup })) {
      await writeFile(join(session, name), bytes);
      await writeFile(join(other, name), png);
      await writeFile(join(dir, name), png);
    }
    const cwd = process.cwd();
    try {
      process.chdir(other);
      for (const [part, bytes] of [['mask', mask], ['markup', markup]]) {
        await registered.execute({ prompt: 'edit', images: ['source.png'], [part]: `${part}.png` }, execution(session));
        const { url, init } = calls.at(-1);
        assert.match(url, /\/images\/edits$/);
        assert.ok(init.body.includes(source) && init.body.includes(bytes) && !init.body.includes(png));
        assert.equal(init.body.toString('latin1').split(`name="${part}"`).length, 2);
      }
      assert.equal(calls.length, 2);
    } finally { process.chdir(cwd); }
  });
});

await check('non-PNG, opaque, malformed, wrong-sized and unverifiable masks never reach the gateway', async () => {
  await withGateway(null, async (dir, calls) => {
    const source = join(dir, 'source.png');
    const mask = join(dir, 'mask.png');
    const edit = () => registered.execute({ prompt: 'edit', images: [source], mask }, execution(dir));
    await writeFile(source, png);
    for (const [bytes, reason] of [
      [Buffer.from('GIF89a\x08\x00\x08\x00'), /PNG/i],
      [png, /alpha/i],
      [tinyPng({ alpha: true }).subarray(0, 33), /PNG/i],
      [tinyPng({ alpha: true, height: 4 }), /must match/i],
    ]) {
      await writeFile(mask, bytes);
      await assert.rejects(edit(), reason);
    }
    await writeFile(mask, tinyPng({ alpha: true }));
    await writeFile(source, Buffer.from([0xff, 0xd8, 0xff]));
    await assert.rejects(edit(), /dimensions/i);
    assert.equal(calls.length, 0);
  });
});

await check('only an omitted resolution uses and validates the configured default', async () => {
  for (const defaultResolution of ['1024x1024', '3840x3840']) {
    await withGateway(null, async (dir, calls) => {
      const run = (args) => registered.execute({ prompt: 'size', ...args }, execution(dir));
      for (const resolution of ['auto', '1536x1024']) {
        const result = await run({ resolution });
        assert.equal(result.size, resolution);
        assert.equal(JSON.parse(calls.at(-1).init.body).size, resolution);
        assert.equal(registered.output.presentationMeta({}, result).size, resolution);
      }
      if (defaultResolution === '1024x1024') assert.equal((await run({})).size, defaultResolution);
      else await assert.rejects(run({}), /8294400/);
      await assert.rejects(run({ resolution: 'invalid' }), /Invalid resolution/);
      assert.equal(calls.length, defaultResolution === '1024x1024' ? 3 : 2);
    }, { defaultResolution });
  }
});

await check('a semicolon inside an array path is literal; invalid source entries never start a generation', async () => {
  await withGateway(null, async (dir, calls) => {
    await writeFile(join(dir, 'test;name.png'), png);
    const run = (images) => registered.execute({ prompt: 'edit', images }, execution(dir));
    for (const images of [[''], ['   '], ['test;name.png', '']]) await assert.rejects(run(images), /path/i);
    // DSH validates the item type before the tool body sees the array.
    for (const images of [[null], [123]]) await assert.rejects(run(images), /images\[0\].*string/i);
    assert.equal(calls.length, 0);
    await run(['test;name.png']);
    assert.equal(calls.length, 1);
    assert.match(calls[0].url, /\/images\/edits$/);
  });
});

await check('the presence of source images is the switch, and nothing else is', async () => {

  const dir = await mkdtemp(join(tmpdir(), 'dsh-switch-'));
  const sourcePath = join(dir, 'cat.png');
  await writeFile(sourcePath, png);
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    calls.push(url);
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir: dir }));

  const edited = await registered.execute({ prompt: 'x', images: [sourcePath] }, execution());
  if (!calls.at(-1).endsWith('/images/edits')) throw new Error(calls.at(-1));
  if ('mode' in edited) throw new Error('the result still reports a mode');

  const generated = await registered.execute({ prompt: 'x' }, execution());
  if (!calls.at(-1).endsWith('/images/generations')) throw new Error(calls.at(-1));

  const stray = await registered
    .execute({ prompt: 'x', mode: 'edit' }, execution())
    .then(() => 'resolved', (error) => error.message);
  if (stray !== 'resolved' && !/unknown|unexpected|invalid/i.test(stray)) {
    throw new Error(`a stray mode argument produced: ${stray}`);
  }
  if (!calls.at(-1).endsWith('/images/generations') && stray === 'resolved') {
    throw new Error('a stray mode argument rerouted the call');
  }

  globalThis.fetch = original;
  await rm(dir, { recursive: true, force: true });
});

await check('an error keeps the provider message', async () => {
  applyPlugin(Config({ secret: 'wrong', outputDir }));
  const message = await registered
    .execute({ prompt: 'x' }, { signal: new AbortController().signal })
    .then(
      () => 'resolved',
      (error) => error.message,
    );
  if (!message.includes('HTTP 401')) throw new Error(message);
  if (!message.includes('bad key')) throw new Error(message);
});

await check('a non-JSON body is reported instead of swallowed', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('<html>gateway</html>', { status: 200 });
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  const message = await registered
    .execute({ prompt: 'x' }, { signal: new AbortController().signal })
    .then(
      () => 'resolved',
      (error) => error.message,
    );
  globalThis.fetch = original;
  if (!message.includes('non-JSON')) throw new Error(message);
  if (!message.includes('<html>gateway</html>')) throw new Error(`the body preview is missing: ${message}`);
});

await check('the binary bytes of an unparseable body never reach the message', async () => {
  const original = globalThis.fetch;
  const binary = new Uint8Array([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x01, 0x02, 0x03]);
  globalThis.fetch = async () => new Response(binary, { status: 200 });
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  const message = await registered
    .execute({ prompt: 'x' }, { signal: new AbortController().signal })
    .then(
      () => 'resolved',
      (error) => error.message,
    );
  globalThis.fetch = original;
  if (!message.includes('·')) throw new Error(`non-printable bytes were not masked: ${message}`);
});

await check('every error envelope shape the gateways use is read', async () => {
  const original = globalThis.fetch;
  const cases = [
    ['{"error":"a bare string"}', 'a bare string'],
    ['{"error":{"message":"upstream timeout","code":"timeout"}}', 'upstream timeout (timeout)'],
    ['{"error":{"message":"just a message"}}', 'just a message'],
    ['{"message":"hoisted to the top"}', 'hoisted to the top'],
    ['{}', 'HTTP 400'],
  ];
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  for (const [payload, expected] of cases) {
    globalThis.fetch = async () => new Response(payload, { status: 400 });
    const message = await registered
      .execute({ prompt: 'x' }, { signal: new AbortController().signal })
      .then(
        () => 'resolved',
        (error) => error.message,
      );
    if (!message.includes(expected)) throw new Error(`${payload} produced "${message}"`);
    if (!message.includes('HTTP 400')) throw new Error(`the status was dropped from "${message}"`);
  }
  globalThis.fetch = original;
});

await check('an HTTP 200 carrying an error envelope is still a failure', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify({ error: { message: 'content policy violation', code: 'moderation' } }), { status: 200 });
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  const message = await registered
    .execute({ prompt: 'x' }, { signal: new AbortController().signal })
    .then(
      () => 'resolved',
      (error) => error.message,
    );
  globalThis.fetch = original;
  if (!message.includes('content policy violation')) throw new Error(message);
  if (message.includes('no data array')) throw new Error(`the envelope was mistaken for a missing data array: ${message}`);
});

await check('a broken response body never replays a billable POST', async () => {
  for (const status of [200, 503]) {
    await withGateway(() => new Response(new ReadableStream({ start(c) { c.error(new Error('interrupted')); } }), { status }), async (dir, calls) => {
      await assert.rejects(registered.execute({ prompt: 'once' }, execution(dir)), /response body could not be read/);
      assert.equal(calls.length, 1);
      assert.deepEqual(await readdir(dir), []);
    });
  }
});

await check('a GIF request returning PNG reports PNG without invented animation details', async () => {
  await withGateway(null, async (dir) => {
    const value = await registered.execute({ prompt: 'still', format: 'gif' }, execution(dir));
    assert.equal(value.format, 'png');
    assert.equal(registered.output.presentationMeta({}, value).format, 'png');
    assert.ok(!('frames' in value) && !('frameDurationMs' in value));
    assert.doesNotMatch(registered.output.render({}, value)[0].text, /gif| frames at /i);
  });
});

await check('cancelling between file writes retains the first path and stops the batch', async () => {
  await withGateway(() => Response.json({ data: [frame, frame] }), async (dir, calls) => {
    const controller = new AbortController();
    const signal = controller.signal;
    const first = join(dir, 'part-1.png');
    const { existsSync } = await import('node:fs');
    const checkAbort = signal.throwIfAborted.bind(signal);
    signal.throwIfAborted = () => { if (existsSync(first)) controller.abort(); checkAbort(); };
    await assert.rejects(registered.execute({ prompt: 'stop', count: 2 }, execution(dir, signal)),
      error => error.name === 'AbortError' && error.message.includes(first));
    assert.deepEqual(await readdir(dir), ['part-1.png']);
    assert.deepEqual(await readFile(first), png);
    assert.equal(calls.length, 1);
  }, { fileNameFormat: 'part-{index}' });
});

await check('an output path blocked by a file or containing NUL never starts generation', async () => {
  await withGateway(null, async (dir, calls) => {
    await writeFile(join(dir, 'occupied'), 'original');
    const locations = ['occupied', 'occupied/sub/folder', 'bad\0name'];
    if (process.platform === 'win32') locations.push('shots/NUL.1', 'bad*name', 'x'.repeat(256));
    for (const location of locations) {
      await assert.rejects(registered.execute({ prompt: 'new', location }, execution(dir)), /output directory/i);
      assert.equal(calls.length, 0);
    }
    assert.deepEqual(await readdir(dir), ['occupied']);
    assert.equal(await readFile(join(dir, 'occupied'), 'utf8'), 'original');
  });
});

await check('an edit can override a blocked default and save the Chinese prompt in its session', async () => {
  await withGateway(null, async (dir, calls) => {
    await writeFile(join(dir, 'occupied.png'), png);
    const edit = { prompt: '海边日落', images: ['occupied.png'] };
    await assert.rejects(registered.execute(edit, execution(dir)), /output directory/i);
    assert.equal(calls.length, 0);
    const result = await registered.execute({ ...edit, location: '图集/今天' }, execution(dir));
    assert.equal(result.images[0].path, join(dir, '图集', '今天', '海边日落.png'));
    assert.deepEqual(await readFile(result.images[0].path), png);
    assert.equal(calls.length, 1);
  }, { outputDir: 'occupied.png', fileNameFormat: '{prompt}' });
});

await check('an empty success response fails once without creating the destination', async () => {
  await withGateway(() => Response.json({ data: [] }), async (dir, calls) => {
    await assert.rejects(registered.execute({ prompt: 'empty', location: 'out' }, execution(dir)), /no images/i);
    assert.deepEqual(await readdir(dir), []);
    assert.equal(calls.length, 1);
  });
});

await check('an echoed endpoint in a gateway error hides its query but preserves the diagnosis', async () => {
  const query = '?version=1&sig=private-value';
  const base = 'https://gateway.invalid/v1';
  await withGateway(() => Response.json({ error: `额度不足: ${base}/images/generations${query}` }, { status: 400 }), async (dir, calls) => {
    await assert.rejects(registered.execute({ prompt: 'new' }, execution(dir)), error => {
      assert.match(error.message, /额度不足/);
      assert.doesNotMatch(error.message, /private-value/);
      return true;
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, `${base}/images/generations${query}`);
  }, { apiUrl: base + query });
});

await check('plain and structured errors preserve Chinese diagnostics without echoing credentials', async () => {
  for (const reply of [
    () => new Response('额度不足 Bearer test-token', { status: 400 }),
    () => Response.json({ detail: '额度不足 sk-test' }, { status: 401 }),
    () => Response.json({ message: '额度不足', data: [] }),
    () => Response.json({ error: { message: '额度不足', code: 402 } }, { status: 400 }),
  ]) {
    await withGateway(reply, async (dir, calls) => {
      await assert.rejects(registered.execute({ prompt: 'x' }, execution(dir)), (error) => {
        assert.match(error.message, /额度不足/);
        assert.doesNotMatch(error.message, /sk-test|test-token/);
        return true;
      });
      assert.equal(calls.length, 1);
    });
  }
});

await check('large PNG responses survive unoptimized RegExp execution and save exactly once', async () => {
  const bytes = tinyPng({ width: 1536, height: 1024, level: 0 });
  const text = bytes.toString('base64');
  const wrapped = text.slice(0, 76) + '\r\n' + text.slice(76);
  await withGateway(() => Response.json({ data: [{ b64_json: wrapped }] }), async (dir, calls) => {
    const result = await registered.execute({ prompt: 'large', resolution: '1536x1024' }, execution(dir));
    assert.equal(calls.length, 1);
    assert.equal(result.images.length, 1);
    assert.ok((await readFile(result.images[0].path)).equals(bytes));
    assert.equal((await readdir(dir)).length, 1);
  });
  const { decodeImage } = await import('../index.js');
  assert.throws(() => decodeImage(text.slice(0, -4) + 'A!AA', 'Image 2'), /Image 2 is not valid base64/);
  assert.throws(() => decodeImage(' '.repeat(5 * 1024 * 1024), 'Image 1'), /without base64 data/);
});

await check('a bad second entry rejects the batch before file 1 or the directory is written', async () => {
  for (const bad of [null, {}, { b64_json: 'not valid!' }, { b64_json: 'dGV4dA==' }, { b64_json: [frame.b64_json] },
    { b64_json: 'iVBORw0KGgo=' }, { b64_json: Buffer.from('<html><svg></svg></html>').toString('base64') }]) {
    await withGateway(() => Response.json({ data: [frame, bad] }), async (dir, calls) => {
      await assert.rejects(registered.execute({ prompt: 'batch', count: 2, location: 'out' }, execution(dir)), /Image 2/);
      assert.deepEqual(await readdir(dir), []);
      assert.equal(calls.length, 1);
    });
  }
});

await check('a mid-batch disk failure reports the saved path and preserves existing files without another request', async () => {
  await withGateway(() => Response.json({ data: [frame, frame] }), async (dir, calls) => {
    for (let i = 1; i <= 50; i++) await writeFile(join(dir, `part-2${i === 1 ? '' : `-${i}`}.png`), 'existing');
    const saved = join(dir, 'part-1.png');
    await assert.rejects(registered.execute({ prompt: 'batch', count: 2 }, execution(dir)), (error) => {
      assert.match(error.message, /save failed/i);
      assert.ok(error.message.includes(saved));
      assert.match(error.message, /1 of 2/);
      return true;
    });
    assert.deepEqual(await readFile(saved), png);
    assert.equal(await readFile(join(dir, 'part-2.png'), 'utf8'), 'existing');
    assert.equal(calls.length, 1);
  }, { fileNameFormat: 'part-{index}' });
});

await check('a signal already aborted before the request is not reported as a cancelled generation', async () => {

  const original = globalThis.fetch;
  let requests = 0;
  globalThis.fetch = async () => {
    requests += 1;
    return new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 });
  };
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  const controller = new AbortController();
  controller.abort();
  const message = await registered
    .execute({ prompt: 'x' }, { signal: controller.signal, agent: { session: { header: { cwd: process.cwd() } } } })
    .then(
      () => 'resolved',
      (error) => error.message,
    );
  globalThis.fetch = original;
  if (!/before the request was sent/i.test(message)) throw new Error(`an already-aborted call reported: ${message}`);

  if (requests !== 0) throw new Error(`${requests} requests were sent for an already-cancelled call`);
});

await check('a cancelled edit stops before looking up any source or sending a request', async () => {
  await withGateway(null, async (dir, calls) => {
    await assert.rejects(registered.execute({ prompt: 'x', images: ['missing.png'] }, execution(dir, AbortSignal.abort())),
      { name: 'AbortError', message: /before the request was sent/i });
    assert.equal(calls.length, 0);
  });
});

await check('the caller signal cancels a request in flight', async () => {

  const original = globalThis.fetch;
  let attempts = 0;
  const started = Promise.withResolvers();
  globalThis.fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      attempts += 1;
      started.resolve();
      if (init.signal.aborted) {
        reject(new Error('aborted'));
        return;
      }
      init.signal.addEventListener('abort', () => reject(new Error('aborted')));
    });
  applyPlugin(Config({ secret: 'sk-test', outputDir }));
  const controller = new AbortController();
  const pending = registered.execute({ prompt: 'x' }, { signal: controller.signal }).then(
    () => 'resolved',
    (error) => error.message,
  );

  await Promise.race([started.promise, pending]);
  controller.abort();
  const message = await pending;
  globalThis.fetch = original;
  if (!/cancel/i.test(message)) throw new Error(`the cancellation is not named: ${message}`);
  if (attempts !== 1) throw new Error(`a cancelled request was retried ${attempts} times`);
});

await check('a timed-out in-flight response is not retried or saved even if the transport resolves late', async () => {
  const timeout = new AbortController();
  await withGateway(() => {
    timeout.abort(new DOMException('expired', 'TimeoutError'));
    return Response.json({ data: [frame] });
  }, async (dir, calls) => {
    const clock = mock.method(AbortSignal, 'timeout', () => timeout.signal);
    try {
      await assert.rejects(registered.execute({ prompt: 'late' }, execution(dir)), { name: 'TimeoutError' });
      assert.equal(calls.length, 1);
      assert.deepEqual(await readdir(dir), []);
    } finally { clock.mock.restore(); }
  });
});

for (const stop of ['cancel', 'timeout']) {
  await check(`${stop} during Retry-After interrupts the wait without another request`, async () => {
    const caller = new AbortController();
    const timeout = new AbortController();
    const started = Promise.withResolvers();
    await withGateway(() => {
      started.resolve();
      return Response.json({ error: 'busy' }, { status: 429, headers: { 'retry-after': '1' } });
    }, async (dir, calls) => {
      const clock = mock.method(AbortSignal, 'timeout', () => timeout.signal);
      try {
        const result = registered.execute({ prompt: 'wait' }, execution(dir, caller.signal));
        await Promise.race([started.promise, result]);
        await nextTurn();
        assert.equal(calls.length, 1);
        const start = performance.now();
        if (stop === 'cancel') caller.abort();
        else timeout.abort(new DOMException('expired', 'TimeoutError'));
        await assert.rejects(result, { name: stop === 'cancel' ? 'AbortError' : 'TimeoutError' });
        assert.ok(performance.now() - start < 500, 'waited for the full Retry-After');
        assert.equal(calls.length, 1);
        assert.equal(clock.mock.callCount(), 1);
      } finally { clock.mock.restore(); }
    });
  });
}

await check('a transient failure is retried, and a permanent one is not', async () => {
  const original = globalThis.fetch;
  applyPlugin(Config({ secret: 'sk-test', outputDir }));

  let attempts = 0;
  const succeed = () => new Response(JSON.stringify({ data: [{ b64_json: png.toString('base64') }] }), { status: 200 });

  globalThis.fetch = async () => {
    attempts += 1;
    if (attempts === 1) return new Response(JSON.stringify({ error: { message: 'overloaded' } }), { status: 503 });
    return succeed();
  };
  const rescued = await registered.execute({ prompt: 'x' }, execution());
  if (attempts !== 2) throw new Error(`expected one retry, saw ${attempts} attempts (returned ${rescued.returned})`);
  if (rescued.returned !== 1) throw new Error('the retry did not produce an image');

  attempts = 0;
  globalThis.fetch = async () => {
    attempts += 1;
    return new Response(JSON.stringify({ error: { message: 'bad request' } }), { status: 400 });
  };
  const refused = await registered.execute({ prompt: 'x' }, execution()).then(
    () => 'resolved',
    (error) => error.message,
  );
  if (attempts !== 1) throw new Error(`a permanent failure was retried ${attempts} times`);
  if (!refused.includes('bad request')) throw new Error(refused);

  globalThis.fetch = original;
});

await check('the output declaration keeps text and metadata in step', async () => {
  const value = {
    images: [{ index: 1, path: join(outputDir, 'p.png'), bytes: 10, mime: 'image/png' }],
    savedTo: outputDir,
    format: 'png',
    model: 'gpt-image-2.5-flare',
    size: 'auto',
    quality: 'auto',
    background: 'auto',
    requested: 1,
    returned: 1,
  };
  const blocks = registered.output.render({ prompt: 'x' }, value);
  if (!blocks[0].text.includes('p.png')) throw new Error(blocks[0].text);
  const meta = registered.output.presentationMeta({ prompt: 'x' }, value);
  assert.equal(meta.images[0].path, value.images[0].path);
  assert.ok(blocks[0].text.includes(value.images[0].path));
  const presented = registered.presentResult({ prompt: 'x' }, { content: blocks, isError: false, meta });
  if (!presented.content[0].text.includes('p.png')) throw new Error(JSON.stringify(presented));
});

await check('a failed call is left to the error card', () => {
  if (registered.presentResult({ prompt: 'x' }, { content: [], isError: true, meta: { images: [] } }) !== undefined) {
    throw new Error('a failure produced a success card');
  }
});

const failures = results.filter((line) => line.startsWith('FAIL'));
console.log(['live contract', ...results].join('\n'));
console.log(failures.length === 0 ? '\nALL PASS' : `\n${failures.length} FAILED`);
await rm(outputDir, { recursive: true, force: true });
process.exitCode = failures.length === 0 ? 0 : 1;
