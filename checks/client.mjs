import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true, writable: true });
globalThis.document = { baseURI: 'https://host.invalid/apps/dsh/', documentElement: { getAttribute: () => null } };

let activeLocale = 'zh-CN';
const localeListeners = new Set();

const registeredDictionaries = [];
const localeService = {
  getSnapshot: () => ({ active: activeLocale }),
  subscribe: (listener) => {
    localeListeners.add(listener);
    return () => localeListeners.delete(listener);
  },
  register: (namespace, dict) => {
    registeredDictionaries.push({ namespace, dict });
    return () => {};
  },
};
const setLocale = (next) => {
  activeLocale = next;
  for (const listener of [...localeListeners]) listener();
};

let captured = null;
globalThis.window = Object.assign(new EventTarget(), { __ModuleLoader__: { load: (descriptor) => (captured = descriptor) } });

let hooks = [];
let cursor = 0;
let effects = [];
const previews = [];

const renderComponent = (type, props, children) => {
  if (typeof type !== 'function') return { type, props: { ...(props ?? {}), children }, children };
  const withChildren = { ...(props ?? {}) };
  if (children !== undefined) withChildren.children = children;

  if (type.prototype && typeof type.prototype.render === 'function') {
    const instance = new type(withChildren);
    if (type.name === 'ImagePreview') previews.push(instance);
    instance.props = withChildren;
    instance.state = instance.state ?? {};
    const parent = cursor;
    cursor = 0;
    try {
      const rendered = instance.render();
      cursor = parent;
      return rendered;
    } catch (error) {
      if (typeof type.getDerivedStateFromError !== 'function') {
        cursor = parent;
        throw error;
      }
      instance.state = { ...instance.state, ...type.getDerivedStateFromError(error) };
      const rendered = instance.render();
      cursor = parent;
      return rendered;
    }
  }

  const parent = cursor;
  cursor = 0;
  const rendered = type(withChildren);
  cursor = parent;
  return Array.isArray(rendered) ? { type: 'fragment', props: { children: rendered }, children: rendered } : rendered;
};

const react = {
  createElement: (type, props, ...children) =>
    renderComponent(type, props, children.length === 0 ? props?.children : children.length === 1 ? children[0] : children),
  useState: (initial) => {
    const slot = cursor++;
    if (hooks[slot] === undefined) hooks[slot] = typeof initial === 'function' ? initial() : initial;
    return [
      hooks[slot],
      (next) => {
        hooks[slot] = typeof next === 'function' ? next(hooks[slot]) : next;
      },
    ];
  },
  useEffect: (fn) => effects.push(fn),

  useLayoutEffect: (fn) => effects.push(fn),
  useCallback: (fn) => fn,

  useId: () => 'image-settings-test',
  useRef: (initial) => ({ current: initial }),

  Component: class Component {
    constructor(props) {
      this.props = props;
      this.state = {};
    }
  },
  useSyncExternalStore: (subscribe, getSnapshot) => getSnapshot(),
};

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');
new Function('window', source)(globalThis.window);

const results = [];
const check = async (label, fn) => {
  try {
    await fn();
    results.push(`ok   ${label}`);
  } catch (error) {
    results.push(`FAIL ${label}: ${error.message}`);
  }
};

const plugin = captured.factory((id) => {
  if (id === 'react') return react;
  throw new Error(`unexpected require(${id})`);
});

const walk = (node, visit) => {
  if (Array.isArray(node)) return node.forEach((child) => walk(child, visit));
  if (!node || typeof node !== 'object') return;
  visit(node);
  const rendered = node.props?.children;
  if (Array.isArray(rendered)) rendered.forEach((child) => walk(child, visit));
  else if (rendered && typeof rendered === 'object') walk(rendered, visit);
};

const pump = () => new Promise((resolve) => setTimeout(resolve, 0));

const registrations = [];
const injections = [];
const mutations = [];
const describeValue = {
  writable: true,
  namespaces: [
    {
      ns: 'dsh-image-generation',
      revision: 7,
      value: {
        apiUrl: 'https://api.example/v1',
        // The key arrives as an ordinary field now. It used to be withheld by role('secret'),
        // which is what left the settings page unable to show or copy it.
        secret: 'sk-test',
        model: 'gpt-image-2',
        quality: 'high',
        count: 2,
        outputFormat: 'png',
        outputCompression: 90,
        background: 'opaque',
        moderation: 'auto',
        complexity: 'medium',
        safetyIdentifier: 'hashed-42',
        user: '',
        outputDir: 'D:\\shots',
        requestTimeoutSec: 300,
      },
    },
  ],
};

const settingsApi = {
  describe: async () => ({ ok: true, value: describeValue }),
  mutate: async (ns, ops, revision) => {
    mutations.push({ ns, ops, revision });
    return {
      ok: true,
      value: { ns, revision: revision + 1, value: describeValue.namespaces[0].value, secrets: describeValue.namespaces[0].secrets },
    };
  },
};

const desktopFiles = {};
plugin.apply({
  locale: localeService,
  remote: { settings: settingsApi },
  get: name => name === 'remote.desktopFiles' ? desktopFiles : undefined,
  effect: (fn) => fn(),
  slots: {
    inject: (name, callback) => {
      injections.push(name);
      return callback();
    },
    register: (descriptor, component) => {
      registrations.push({ descriptor, component });
      return () => {};
    },
  },
});

const section = registrations.find((row) => row.descriptor.name === 'settings.section').component;
const toolView = registrations.find((row) => row.descriptor.name === 'tool.call.toolview').component;

const toolViewRow = registrations.find((row) => row.descriptor.name === 'tool.call.toolview');
const injectDecl = toolViewRow?.descriptor?.inject;

await check('the toolview declares its injection face the way the seat expects', () => {

  if (typeof injectDecl !== 'function') {
    throw new Error(`inject must be a factory, got ${injectDecl === undefined ? 'undefined' : typeof injectDecl}`);
  }
  const face = injectDecl();
  if (!face || typeof face !== 'object' || Array.isArray(face)) throw new Error('the factory did not return a face object');
  if (typeof face.hooks?.toolCallArgumentsPartial !== 'function') throw new Error('the face lost the arguments hook');
});

const partialFactory = typeof injectDecl === 'function' ? injectDecl().hooks.toolCallArgumentsPartial : null;

await check('the injected arguments hook follows its contract', () => {
  if (typeof partialFactory !== 'function') throw new Error('the streaming-arguments hook was not injected');

  const hook = partialFactory({}, {});
  if (typeof hook !== 'function') throw new Error('the factory did not return a Hook');
  if (hook() !== '') throw new Error('a missing assistant source did not read as empty');

  const blocks = [{ kind: 'tool-call', callId: 'c1', argsRaw: '{"prompt":"live' }];
  const bound = partialFactory({}, { callId: 'c1', assistant: { subscribe: () => () => {}, getSnapshot: () => ({ blocks }) } });
  if (bound() !== '{"prompt":"live') throw new Error('the streaming prefix was not read');
  const other = partialFactory({}, { callId: 'nope', assistant: { subscribe: () => () => {}, getSnapshot: () => ({ blocks }) } });
  if (other() !== '') throw new Error("another call's arguments leaked in");
});

await check('a snapshot without blocks degrades instead of throwing', () => {

  const shapes = [
    { getSnapshot: () => ({}) },
    { getSnapshot: () => ({ blocks: null }) },
    { getSnapshot: () => ({ blocks: 'nope' }) },
    { getSnapshot: () => undefined },
    {
      getSnapshot: () => {
        throw new Error('snapshot blew up');
      },
    },
  ];
  for (const assistant of shapes) {
    const bound = partialFactory({}, { callId: 'c1', assistant: { subscribe: () => () => {}, ...assistant } });
    if (bound() !== '') throw new Error(`a bad snapshot shape did not degrade: ${JSON.stringify(assistant.getSnapshot?.() ?? null)}`);
  }
});

const mount = () => {
  hooks = [];
  cursor = 0;
  effects = [];
  const tree = section({ close: () => {} });
  const pending = effects;
  effects = [];
  pending.forEach((effect) => effect());
  return tree;
};

const rerender = () => {
  cursor = 0;
  effects = [];
  const tree = section({ close: () => {} });
  const pending = effects;
  effects = [];
  pending.forEach((effect) => effect());
  return tree;
};

let tree = mount();
const settle = async (rounds = 4) => {
  for (let round = 0; round < rounds; round += 1) {
    await pump();
    tree = rerender();
  }
  return tree;
};

const findAllByType = (type, extra = {}) => {
  const found = [];
  walk(tree, (node) => {
    if (node.type !== type) return;
    for (const [key, value] of Object.entries(extra)) if (node.props?.[key] !== value) return;
    found.push(node);
  });
  return found;
};

const findByType = (type, extra = {}) => {
  let found = null;
  walk(tree, (node) => {
    if (node.type !== type) return;
    for (const [key, value] of Object.entries(extra)) if (node.props?.[key] !== value) return;
    found = node;
  });
  return found;
};

const findByText = (text) => {
  let found = null;
  walk(tree, (node) => {
    if (node.children === text || (Array.isArray(node.children) && node.children.includes(text))) found = node;
  });
  return found;
};

const chooseTab = (label) => {
  findByText(label).props.onClick();
  tree = rerender();
};

const openSettingsTab = async (label) => {
  tree = mount();
  await settle();
  chooseTab(label);
};

await check('the module registers itself under the package id', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  if (captured.id !== manifest.name) throw new Error(`${captured.id} != ${manifest.name}`);
});

await check('the plugin injects both slots', () => {
  if (injections.join(',') !== 'settings.section,tool.call.toolview') throw new Error(injections.join(','));
});

await check('the plugin declares the services it reaches for', () => {

  for (const service of ['slots', 'locale', 'remote', 'remote.settings']) {
    if (!plugin.inject.includes(service)) throw new Error(`missing inject entry: ${service}`);
  }
});

await check('the settings section takes its own id after Models', () => {
  const descriptor = registrations.find((row) => row.descriptor.name === 'settings.section').descriptor;
  if (descriptor.id !== 'image-generation') throw new Error(descriptor.id);
  if (descriptor.order !== 13) throw new Error(String(descriptor.order));
  if (descriptor.label() !== '图片生成') throw new Error(descriptor.label());
});

await check('the tool card claims the generate_image key', () => {
  if (registrations.find((row) => row.descriptor.name === 'tool.call.toolview').descriptor.key !== 'generate_image') {
    throw new Error('wrong key');
  }
});

await check('the first paint shows the loading line in the document language', () => {
  if (!JSON.stringify(tree).includes('正在读取设置')) throw new Error('missing loading line');
});

await check('theme settings is the first and default tab, with other tabs in their original order', async () => {
  await settle();
  const tabs = findAllByType('button', { role: 'tab' });
  assert.deepEqual(tabs.map((button) => button.children[1]), ['主题设置', '模型连接', '默认参数', '文件保存', '高级设置']);
  assert.equal(tabs[0].props['aria-selected'], true);
  assert.equal(tabs[0].props['aria-controls'], findByType('div', { role: 'tabpanel', hidden: false }).props.id);
  assert.equal(findByText('保存'), null);
});

await check('the form renders the stored values once describe resolves', async () => {
  await settle();
  chooseTab('模型连接');
  const text = JSON.stringify(tree);
  if (!text.includes('图片生成')) throw new Error('title missing');
  if (!text.includes('gpt-image-2')) throw new Error('model missing');
  if (!text.includes('D:\\\\shots')) throw new Error('outputDir missing');
});

await check('the stored key is shown, masked only until revealed', () => {
  const password = findByType('input', { type: 'password' });
  if (!password) throw new Error('no key field');
  // The value itself is present, so the key can be read back and copied, and it is masked
  // by the input type rather than withheld from the page.
  if (password.props.value !== 'sk-test') throw new Error(`value was "${password.props.value}"`);
  // A show control must exist, and turning it on must switch THIS field to plain text. The
  // lookup is by value, because a bare type:'text' also matches every ordinary input.
  const toggle = findByText('显示');
  if (!toggle) throw new Error('no reveal control');
  toggle.props.onClick();
  tree = rerender();
  const revealed = findAllByType('input').find((node) => node.props.value === 'sk-test' && node.props.type === 'text');
  if (!revealed) {
    const seen = findAllByType('input')
      .filter((node) => String(node.props.value ?? '').startsWith('sk-'))
      .map((node) => `${node.props.type}:${node.props.value}`);
    throw new Error(`the key could not be revealed (${seen.join(', ') || 'no sk- field at all'})`);
  }
  const hide = findByText('隐藏');
  if (!hide) throw new Error('no hide control once revealed');
  hide.props.onClick();
  tree = rerender();
});

await check('png locks the compression slider', () => {
  chooseTab('默认参数');
  const slider = findByType('input', { type: 'range' });
  if (!slider) throw new Error('no slider');
  if (slider.props.disabled !== true) throw new Error('slider stayed enabled');
});

await check('the GPT Image 2.6 models are offered as quick picks', async () => {
  await openSettingsTab('模型连接');
  const text = JSON.stringify(tree);
  for (const model of ['gpt-image-2.6-flare', 'gpt-image-2.6-sunburst']) {
    if (!text.includes(model)) throw new Error(`${model} is not offered`);
  }
  if (!text.includes('GPT Image 2.6')) throw new Error('the model hint does not mention 2.6');
});

const optionValues = (node) => {
  const children = Array.isArray(node.props?.children) ? node.props.children : node.props?.children ? [node.props.children] : [];
  return children.filter((child) => child && child.type === 'option').map((child) => String(child.props?.value));
};

await check('the complexity row offers the three planning levels', async () => {
  await openSettingsTab('默认参数');
  const select = findAllByType('select').find((node) => optionValues(node).includes('medium'));
  if (!select) throw new Error('no select offers a planning level');
  if (optionValues(select).join(',') !== 'auto,low,medium,high') throw new Error(optionValues(select).join(','));
  if (select.props.value !== 'medium') throw new Error(`the stored level was ${select.props.value}`);

  select.props.onChange({ target: { value: 'high' } });
  tree = rerender();
  mutations.length = 0;
  await findByText('保存').props.onClick();
  const op = mutations[0].ops.find((entry) => entry.path[0] === 'complexity');
  if (!op) throw new Error('complexity was not saved');
  if (op.value !== 'high') throw new Error(`saved ${op.value}`);
});

await check('gif and svg are selectable and lock the compression slider', async () => {
  await openSettingsTab('默认参数');
  const formatSelect = findAllByType('select').find((node) => optionValues(node).includes('gif'));
  if (!formatSelect) throw new Error('the format select does not offer gif');
  if (!optionValues(formatSelect).includes('svg')) throw new Error('the format select does not offer svg');

  formatSelect.props.onChange({ target: { value: 'gif' } });
  tree = rerender();
  if (findByType('input', { type: 'range' })?.props.disabled !== true) throw new Error('gif did not lock compression');

  const again = findAllByType('select').find((node) => optionValues(node).includes('svg'));
  again.props.onChange({ target: { value: 'jpeg' } });
  tree = rerender();
  if (findByType('input', { type: 'range' })?.props.disabled === true) throw new Error('jpeg did not unlock compression');

  const jpeg = findAllByType('select').find((node) => optionValues(node).includes('svg'));
  jpeg.props.onChange({ target: { value: 'png' } });
  tree = rerender();
});

await check('the safety identifier is editable and saved beside the legacy user field', async () => {
  await openSettingsTab('高级设置');
  const text = JSON.stringify(tree);
  if (!text.includes('hashed-42')) throw new Error('the stored safety identifier is not shown');
  if (!text.includes('安全标识')) throw new Error('the safety identifier row is missing');

  const fields = findAllByType('input').filter((node) => node.props.value === 'hashed-42');
  if (fields.length !== 1) throw new Error(`${fields.length} fields carry the safety identifier`);
  fields[0].props.onChange({ target: { value: 'hashed-99' } });
  tree = rerender();
  mutations.length = 0;
  await findByText('保存').props.onClick();
  const op = mutations[0].ops.find((entry) => entry.path[0] === 'safetyIdentifier');
  if (!op) throw new Error('the safety identifier was not saved');
  if (op.value !== 'hashed-99') throw new Error(`saved ${op.value}`);
  const userOp = mutations[0].ops.find((entry) => entry.path[0] === 'user');
  if (!userOp) throw new Error('the legacy user field stopped being written');
});

await check('saving restates every field, the key included', async () => {
  mutations.length = 0;
  const save = findByText('保存');
  if (!save) throw new Error('no save button');
  await save.props.onClick();
  if (mutations.length !== 1) throw new Error(`mutate ran ${mutations.length} times`);
  const { ns, ops, revision } = mutations[0];
  if (ns !== 'dsh-image-generation') throw new Error(ns);
  if (revision !== 7) throw new Error(`revision ${revision}`);
  const fields = ops.map((op) => op.path[0]);
  // The key is written like any other field now. It was previously withheld, which is what
  // made a saved key impossible to read back from this page.
  if (!fields.includes('secret')) throw new Error('the key was withheld from the write');
  const secret = ops.find((op) => op.path[0] === 'secret');
  if (secret.value !== 'sk-test') throw new Error(`the key was written as "${secret.value}"`);
  if (!fields.includes('apiUrl')) throw new Error('apiUrl was not saved');
  if (!fields.includes('outputFormat')) throw new Error('outputFormat was not saved');
});

await check('a newly typed key becomes one secret write', async () => {
  await openSettingsTab('模型连接');
  mutations.length = 0;
  const password = findByType('input', { type: 'password' });
  if (!password) throw new Error('no key field');
  password.props.onChange({ target: { value: 'sk-new' } });
  tree = rerender();
  const save = findByText('保存');
  await save.props.onClick();
  const keyOps = mutations[0].ops.filter((op) => op.path[0] === 'secret');
  if (keyOps.length !== 1) throw new Error(`secret ops ${keyOps.length} in ${JSON.stringify(mutations[0].ops.map((op) => op.path[0]))}`);
  if (keyOps[0].value !== 'sk-new') throw new Error(keyOps[0].value);
});

await check('a successful write reports the saved state', () => {
  // The harness applies state updates on the next render pass, so the message a successful
  // save set is visible only after re-rendering.
  tree = rerender();
  if (!JSON.stringify(tree).includes('已保存')) throw new Error('no saved message');
});

await check('a revision conflict is explained and the form reloads', async () => {
  const original = settingsApi.mutate;
  settingsApi.mutate = async () => {
    throw new Error('settings/conflict');
  };
  await openSettingsTab('模型连接');
  const save = findByText('保存');
  await save.props.onClick();
  settingsApi.mutate = original;
  tree = rerender();
  if (!JSON.stringify(tree).includes('设置已在别处改动')) throw new Error('conflict was not explained');
});

await check('a wire settings/conflict reloads the current revision even without conflict in the message', async () => {
  const original = settingsApi.mutate;
  const row = describeValue.namespaces[0];
  const revision = row.revision;
  try {
    await openSettingsTab('模型连接');
    settingsApi.mutate = async () => {
      row.revision = 42;
      return { ok: false, error: { code: 'settings/conflict', message: 'version mismatch' } };
    };
    await findByText('保存').props.onClick();
    tree = rerender();
    assert.match(JSON.stringify(tree), /请重新填写/);
    settingsApi.mutate = original;
    await findByText('保存').props.onClick();
    assert.equal(mutations.at(-1).revision, 42);
  } finally {
    settingsApi.mutate = original;
    row.revision = revision;
  }
});

await check('an unrelated provider cannot become the image settings form when this plugin is missing', async () => {
  const original = settingsApi.describe;
  try {
    settingsApi.describe = async () => ({ ok: true, value: { namespaces: [
      { ns: 'another-provider', value: { apiUrl: 'not-ours', outputFormat: 'png' } },
    ] } });
    tree = mount();
    await settle();
    assert.match(JSON.stringify(tree), /当前配置里没有这个插件的配置项/);
    assert.doesNotMatch(JSON.stringify(tree), /not-ours/);
    assert.ok(!findByText('保存'));
  } finally { settingsApi.describe = original; }
});

await check('a missing settings API says so instead of blanking the section', async () => {
  const localRegistrations = [];
  const localPlugin = captured.factory((id) => (id === 'react' ? react : undefined));
  localPlugin.apply({
    locale: localeService,
    remote: {},
    effect: (fn) => fn(),
    slots: {
      inject: (name, callback) => callback(),
      register: (descriptor, component) => {
        localRegistrations.push({ descriptor, component });
        return () => {};
      },
    },
  });
  const local = localRegistrations.find((row) => row.descriptor.name === 'settings.section').component;
  hooks = [];
  cursor = 0;
  effects = [];
  local({ close: () => {} });
  effects.forEach((effect) => effect());
  await pump();
  cursor = 0;
  effects = [];
  const rendered = local({ close: () => {} });
  const text = JSON.stringify(rendered);
  assert.match(text, /主题设置/);
  assert.match(text, /"children":"生成动效"/);
  if (!text.includes('取不到设置 API')) throw new Error(text.slice(0, 200));
  if (!text.includes('undefined')) throw new Error('the diagnostic does not report what the probe returned');
});

await check('the filename pattern is editable and its tokens are offered', async () => {
  await openSettingsTab('文件保存');
  const field = findByType('input', { type: 'text', placeholder: '{time}-{prompt}' });
  if (!field) throw new Error('the filename field is missing');
  if (field.props.value !== '{time}-{prompt}') throw new Error(`value was ${field.props.value}`);
  const text = JSON.stringify(tree);
  for (const token of ['{time}', '{prompt}', '{index}', '{uniq}']) {
    if (!text.includes(token)) throw new Error(`the ${token} token is not offered`);
  }

  field.props.onChange({ target: { value: '{prompt}-{index}' } });
  tree = rerender();
  mutations.length = 0;
  const save = findByText('保存');
  await save.props.onClick();
  const op = mutations[0].ops.find((entry) => entry.path[0] === 'fileNameFormat');
  if (!op) throw new Error('the new pattern was not saved');
  if (op.value !== '{prompt}-{index}') throw new Error(`saved ${op.value}`);
});

await check('the locale service drives the whole section', async () => {
  setLocale('en-US');
  tree = mount();
  await settle(1);
  const text = JSON.stringify(tree);
  if (text.includes('图片生成')) throw new Error('still Chinese after the locale service changed');
  if (!text.includes('Image generation')) throw new Error('missing English title');
  setLocale('zh-CN');
  tree = mount();
  await settle(1);
  if (!JSON.stringify(tree).includes('图片生成')) throw new Error('did not return to Chinese');
});

await check('the label follows the locale service too', () => {
  setLocale('zh-CN');
  if (registrations[0].descriptor.label() !== '图片生成') throw new Error('label is not Chinese');
  setLocale('en-US');
  if (registrations[0].descriptor.label() !== 'Image generation') throw new Error('label is not English');
  setLocale('zh-CN');
});

await check('the sidebar entry and the settings nav read the same label', () => {

  const section = registrations.find((row) => row.descriptor.name === 'settings.section');
  if (typeof section.descriptor.label !== 'function') {
    throw new Error('the label is a frozen string, so it can never follow the locale');
  }
  setLocale('zh-CN');
  const chinese = section.descriptor.label();
  setLocale('en-US');
  const english = section.descriptor.label();
  if (chinese === english) throw new Error('the thunk answers the same text for both locales');
  setLocale('zh-CN');
  if (section.descriptor.label() !== chinese) throw new Error('the thunk does not come back to Chinese');
});

await check('no code path reads the document for the language any more', async () => {

  const source = await readFile(new URL('../client.js', import.meta.url), 'utf8');
  for (const sniff of ['documentElement', 'navigator.language', "getAttribute('lang')"]) {
    if (source.includes(sniff)) throw new Error(`the plugin reads the document for the locale again: ${sniff}`);
  }
});

const renderToolCard = (props) => react.createElement(toolView, props);

const renderCard = (props) => {
  previews.length = 0;
  hooks = [];
  cursor = 0;
  effects = [];
  lastCardProps = props;

  tree = renderToolCard(props);
  return tree;
};

const withDisclosure = (initiallyOpen = false) => {
  let open = initiallyOpen;
  return () => ({
    expanded: open,
    setExpanded(value) {
      open = value;
    },
    toggle() {
      open = !open;
    },
  });
};

let lastCardProps = null;
const rerenderCard = () => {
  cursor = 0;
  effects = [];
  tree = renderToolCard(lastCardProps ?? {});
  const pending = effects;
  effects = [];
  for (const effect of pending) effect();
  return tree;
};

const disclosureButton = (node, label) => {
  let found = null;
  walk(node, (entry) => {
    if (entry.type !== 'button') return;
    if (typeof entry.props?.['aria-expanded'] !== 'string') return;
    const children = Array.isArray(entry.props.children) ? entry.props.children : [entry.props.children];
    const text = children.filter((child) => typeof child === 'string').join('');
    if (text.includes(label)) found = entry;
  });
  return found;
};

const openDisclosure = (node, label) => {
  const button = disclosureButton(node, label);
  if (!button) throw new Error(`no disclosure button labelled ${label}`);
  button.props.onClick();
  return rerenderCard();
};

const promptTextOf = (node) => {
  let text = '';
  walk(node, (entry) => {
    if (entry.type !== 'div') return;
    if (entry.props?.style?.whiteSpace !== 'pre-wrap') return;
    const children = entry.props.children;

    text = typeof children === 'string' ? children : (Array.isArray(children) ? children : []).filter((child) => typeof child === 'string').join('');
  });
  return text;
};

const settledCard = (argsRaw, extra = {}) => ({
  phase: 'result',
  block: {
    call: argsRaw === undefined ? null : { name: 'generate_image', argsRaw },
    argsRaw,
    meta: { images: [], ...extra },
  },
});

await check('the generation canvas has no fake percentage or premature file request and stops at settlement', () => {
  const argsRaw = JSON.stringify({ prompt: 'sunset', resolution: '1536x1024', format: 'png' });
  for (const phase of ['preparing', 'start']) {
    renderCard({ phase, block: { argsRaw } });
    const bar = findByType('div', { role: 'progressbar' });
    assert.ok(bar.props['aria-label'].includes('生成中'));
    assert.equal(bar.props['aria-valuenow'], undefined);
    assert.equal(findAllByType('img').length, 0);
    assert.ok(findByType('div', { className: 'ig-frame ig-stage' }));
    assert.ok(findByType('div', { className: 'ig-art ig-flow' }).props['aria-hidden']);
    assert.ok(findByType('div', { className: 'ig-glass' }));
    const stars = findByType('svg', { className: 'ig-stars' });
    assert.ok(stars.props['aria-hidden']);
    assert.ok(stars.children.length > 1);
    assert.ok(findByType('feGaussianBlur'));
    assert.equal(findAllByType('image').length, 0);
    assert.equal(promptTextOf(tree), 'sunset');
    assert.ok(findByText('1536×1024'));
  }
  for (const block of [{ isError: true }, { error: { code: 'ABORTED' }, isError: true }, { meta: { images: [] } }]) {
    renderCard({ phase: 'result', block });
    assert.ok(!findByType('div', { role: 'progressbar' }));
    assert.ok(!findByType('div', { className: 'ig-frame ig-stage' }));
    assert.ok(!findByType('div', { className: 'ig-art ig-flow' }));
    assert.ok(!findByType('svg', { className: 'ig-stars' }));
  }
  renderCard(settledCard(argsRaw, { images: [{ path: '/a.png' }, { path: '/b.png' }] }));
  assert.ok(findByType('div', { className: 'ig-body ig-batch' }));
  assert.equal(findByType('div', { className: 'ig-gallery' }).children.length, 2);
  assert.equal(findAllByType('div', { 'data-preview': 'loading' }).length, 2);
  assert.ok(!findByType('svg', { className: 'ig-stars' }));
  assert.ok(!findByType('div', { className: 'ig-art ig-flow' }));
  assert.ok(!findByType('div', { className: 'ig-frame ig-stage' }));
  assert.ok(!promptTextOf(tree));
});

await check('glass motion is opt-in and reduced motion keeps the colors still', () => {
  assert.match(source, /@media \(prefers-reduced-motion: no-preference\)\s*\{[^@]*\.ig-flow \.ig-wash-a\s*\{ animation: dsh-ig-glass-wash-a/);
  assert.match(source, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.ig-card \.ig-wash \{ animation: none;/);
  assert.match(source, /\.ig-card \.ig-stage > \.ig-progress \{[^}]*position: absolute;[^}]*height: 3px;/);
  assert.match(source, /\.ig-card \.ig-stars path \{[^}]*animation: dsh-ig-glint/);
});

await check('error text uses contrast-adjusted ink without recoloring its accents', () => {
  assert.match(source, /--ig-danger-ink:\s*color-mix\(in srgb, var\(--ig-danger\) 82%, var\(--ig-ink\)\)/);
  assert.match(source, /\.ig-empty \[role=alert\] \{ color: var\(--ig-danger-ink\)/);
  assert.match(source, /\.ig-discard \{ color: var\(--ig-danger-ink\)/);
  assert.match(source, /\[data-tone=error\] \{ color: var\(--ig-danger-ink\)/);
  assert.match(source, /\.ig-dot \{[^}]*background: var\(--ig-danger\)/);
  assert.match(source, /\[aria-invalid=true\] \{ border-color: var\(--ig-danger\)/);
});

await check('the generating glass uses a white base and theme-independent color washes', () => {
  const field = source.slice(source.indexOf('.ig-card .ig-flow {'), source.indexOf('.ig-card .ig-stars {'));
  assert.match(source, /--ig-art-paper:\s*#fff;/i);
  assert.match(field, /\.ig-flow\s*\{\s*background:\s*var\(--ig-art-paper\);/);
  assert.doesNotMatch(field, /var\(--ig-bg\)|#000|\bblack\b/i);
  for (const letter of ['a', 'b', 'c', 'd']) {
    assert.match(source, new RegExp(`\\.ig-wash-${letter} \\{ stroke: var\\(--ig-flow-${letter}\\); \\}`));
  }
});

await check('glass colors switch immediately in settings and apply to the generating card', async () => {
  const memory = new Map();
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => memory.get(key) ?? null, setItem: (key, value) => memory.set(key, value) },
  });
  try {
    tree = mount();
    await settle();
    const swatches = () => findAllByType('button', { className: 'ig-swatch' });
    assert.deepEqual(swatches().map((button) => button.props['aria-label']), ['彩虹', '琥珀', '海盐', '森林', '莓果', '幻觉']);
    assert.equal(swatches().find((button) => button.props['aria-label'] === '彩虹').props['aria-pressed'], true);
    swatches().find((button) => button.props['aria-label'] === '幻觉').props.onClick();
    tree = rerender();
    assert.equal(swatches().find((button) => button.props['aria-label'] === '幻觉').props['aria-pressed'], true);
    assert.equal(swatches().find((button) => button.props['aria-label'] === '彩虹').props['aria-pressed'], false);
    assert.equal(memory.get('dsh-image-gen-plugin.flow-palette'), 'illusion');
    renderCard({ phase: 'preparing', block: { argsRaw: JSON.stringify({ prompt: 'palette' }) } });
    const card = findByType('div', { className: 'dsh-ig ig-card' });
    assert.equal(card.props['data-flow-palette'], 'illusion');
    assert.deepEqual(card.props.style, {
      '--ig-flow-a': '#6d28d9', '--ig-flow-b': '#a855f7', '--ig-flow-c': '#4f46e5', '--ig-flow-d': '#e879f9',
    });
    setLocale('en-US');
    tree = mount();
    await settle();
    assert.equal(findByType('div', { id: 'image-settings-test-palette' }).children, 'Generation animation');
    assert.equal(swatches()[0].props['aria-label'], 'Rainbow');
    assert.equal(swatches().find((button) => button.props['aria-label'] === 'Illusion').props['aria-pressed'], true);
    setLocale('zh-CN');
    tree = rerender();
    swatches().find((button) => button.props['aria-label'] === '琥珀').props.onClick();
    tree = rerender();
    assert.equal(memory.get('dsh-image-gen-plugin.flow-palette'), 'amber');
    const key = 'dsh-image-gen-plugin.flow-palette';
    for (const [stored, selected] of [['ocean', '海盐'], ['amber', '琥珀'], ['invalid', '彩虹']]) {
      memory.set(key, stored);
      window.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea: globalThis.localStorage }));
      tree = rerender();
      assert.equal(swatches().find(button => button.props['aria-pressed']).props['aria-label'], selected);
      assert.equal(memory.get(key), stored);
    }
  } finally {
    setLocale('zh-CN');
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
});

await check('theme switches immediately, persists independently and keeps the original palette', async () => {
  const key = 'dsh-image-gen-plugin.theme';
  const paletteKey = 'dsh-image-gen-plugin.flow-palette';
  const memory = new Map();
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const storage = { getItem: (name) => memory.get(name) ?? null, setItem: (name, value) => memory.set(name, value) };
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage });
  const sync = (key, storageArea = storage) => window.dispatchEvent(Object.assign(new Event('storage'), { key, storageArea }));
  const settings = () => {
    assert.equal(tree.props.className, 'dsh-ig ig-settings');
    return tree.props['data-ig-theme'];
  };
  const choice = (value) => findByType('input', { type: 'radio', value });
  const select = (value) => { choice(value).props.onChange(); tree = rerender(); };
  const argsRaw = JSON.stringify({ prompt: 'A quiet landscape', resolution: '1536x1024', format: 'png' });
  const running = { phase: 'start', block: { argsRaw } };
  try {
    const savedRequests = mutations.length;
    memory.set(paletteKey, 'forest');
    sync(paletteKey);
    await openSettingsTab('模型连接');
    const model = () => findByType('input', { name: 'model' });
    model().props.onChange({ target: { value: 'unsaved-model' } });
    tree = rerender();
    chooseTab('主题设置');
    assert.equal(settings(), 'modern');
    assert.deepEqual(findAllByType('input', { type: 'radio' }).map(({ props }) => [props.value, props.checked]),
      [['modern', true], ['minimal', false], ['classic', false]]);
    assert.equal(findByText('保存'), null);
    assert.ok(findByText('有未保存的修改'));

    select('minimal');
    assert.equal(settings(), 'minimal');
    assert.equal(memory.get(key), 'minimal');
    assert.equal(memory.get(paletteKey), 'forest');
    assert.equal(findByType('button', { className: 'ig-swatch' }), null);
    findByText('返回配置').props.onClick();
    tree = rerender();
    assert.equal(findByText('模型连接').props['aria-selected'], true);
    assert.equal(model().props.value, 'unsaved-model');
    assert.ok(findByText('有未保存的修改'));
    assert.equal(mutations.length, savedRequests);

    renderCard(running);
    assert.equal(tree.props['data-ig-theme'], 'minimal');
    assert.equal(findByType('div', { className: 'ig-frame ig-stage' }), null);
    assert.equal(findByType('div', { className: 'ig-art ig-flow' }), null);
    const status = findByType('span', { role: 'status' });
    assert.equal(status.props.key, undefined);
    assert.equal(status.children, findByText('生成中…'));
    assert.ok(findByText('1536×1024'));
    assert.equal(promptTextOf(tree), 'A quiet landscape');
    assert.equal(findByType('div', { role: 'progressbar' }).props['aria-valuenow'], undefined);
    renderCard(settledCard(argsRaw, { images: [{ path: '/still.png' }] }));
    assert.equal(tree.props['data-ig-theme'], 'minimal');
    assert.ok(findByType('img'));

    tree = mount();
    await settle();
    select('classic');
    assert.equal(settings(), 'classic');
    assert.equal(memory.get(key), 'classic');
    assert.equal(findByType('button', { className: 'ig-swatch', 'aria-label': '森林' }).props['aria-pressed'], true);
    renderCard(running);
    assert.equal(tree.props['data-ig-theme'], 'classic');
    assert.equal(tree.props['data-flow-palette'], 'forest');
    assert.ok(findByType('div', { className: 'ig-art ig-flow' }));
    assert.ok(findByType('svg', { className: 'ig-stars' }));

    // Starting a fresh module reads the preference from storage, not the old module's store.
    let coldCard;
    const coldPlugin = captured.factory(() => react);
    const disposers = [];
    try {
      coldPlugin.apply({ locale: localeService, remote: { settings: settingsApi }, effect: (fn) => disposers.push(fn()),
        slots: { inject: (_name, callback) => callback(), register: (slot, component) => {
          if (slot.key === 'generate_image') coldCard = component;
        } } });
      assert.equal(react.createElement(coldCard, running).props['data-ig-theme'], 'classic');
    } finally {
      for (const dispose of disposers.reverse()) dispose?.();
    }

    memory.set(key, 'minimal');
    sync(key, {});
    rerenderCard();
    assert.equal(tree.props['data-ig-theme'], 'classic');
    sync(key);
    rerenderCard();
    assert.equal(tree.props['data-ig-theme'], 'minimal');
    memory.set(key, 'unsupported');
    sync(key);
    rerenderCard();
    assert.equal(tree.props['data-ig-theme'], 'modern');
    assert.equal(memory.get(key), 'unsupported');
    memory.clear();
    sync(null);
    rerenderCard();
    assert.equal(tree.props['data-flow-palette'], 'rainbow');
  } finally {
    memory.clear();
    sync(null);
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  }
});

await check('an in-flight settings error is still reported on the independent theme tab', async () => {
  const original = settingsApi.mutate;
  let reply;
  try {
    await openSettingsTab('模型连接');
    settingsApi.mutate = () => new Promise((resolve) => { reply = resolve; });
    const saving = findByText('保存').props.onClick();
    tree = rerender();
    chooseTab('主题设置');
    assert.ok(findByText('保存中...'));
    assert.equal(findByText('保存'), null);
    assert.equal(findByType('input', { type: 'radio', value: 'modern' }).props.checked, true);

    reply({ ok: false, error: { code: 'EPERM', message: 'write failed during theme switch' } });
    await saving;
    tree = rerender();
    assert.ok(findByText('write failed during theme switch'));
    assert.ok(findByText('返回配置'));
  } finally {
    settingsApi.mutate = original;
  }
});

await check('a known canvas keeps its ratio through preview, auto follows the decoded file', () => {
  for (const [resolution, ratio] of [['2048x1152', 16 / 9], ['1024x1536', 2 / 3], ['auto', 1], ['2048x11', 1]]) {
    const argsRaw = JSON.stringify({ prompt: 'canvas', resolution });
    renderCard({ phase: 'start', block: { argsRaw } });
    const frame = findByType('div', { className: 'ig-frame ig-stage' });
    assert.equal(frame.props.style.aspectRatio, String(ratio));
    assert.equal(frame.props['data-wide'], ratio > 1);
    renderCard(settledCard(argsRaw, { size: resolution, images: [{ path: '/poster.png' }] }));
    assert.deepEqual(findByType('div', { 'data-preview': 'loading' }).props.style, frame.props.style);
    const item = previews[0];
    item.active = true;
    item.image = { naturalWidth: 1536, naturalHeight: 1024 };
    item.setState = (update) => Object.assign(item.state, update(item.state));
    item.settle(item.state.src, 'ready');
    tree = item.render();
    assert.equal(findByType('div', { 'data-preview': 'ready' }).props.style.aspectRatio, '1.5');
    assert.equal(findByType('div', { role: 'progressbar' }), null);
    assert.equal(findByType('img').props.style.objectFit, 'contain');
  }
});

await check('a settled call reveals the complete prompt, not a segment', () => {

  const long = `${'段落 '.repeat(300)}END-OF-PROMPT`;
  const settled = renderCard({
    ...settledCard(JSON.stringify({ prompt: long })),
    useDisclosure: withDisclosure(true),
  });
  const shown = promptTextOf(settled);
  if (shown !== long) throw new Error(`the settled pane holds ${shown.length} of ${long.length} characters`);
  if (shown.endsWith('…')) throw new Error('the settled pane was trimmed');
  if (!shown.includes('END-OF-PROMPT')) throw new Error('the tail of the prompt is missing');

  let pane = null;
  walk(settled, (node) => {
    if (node.type === 'div' && node.props?.style?.whiteSpace === 'pre-wrap') pane = node;
  });
  if (!pane) throw new Error('the prompt pane did not render');
  if (pane.props.style.maxHeight !== 260) throw new Error('the settled pane lost its height bound');
  if (pane.props.style.overflowY !== 'auto') throw new Error('the settled pane cannot scroll to the rest');
});

await check('the same prompt is live while running and complete when settled', () => {
  const prompt = 'x'.repeat(500);
  const running = renderCard({
    phase: 'preparing',
    block: {},
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => JSON.stringify({ prompt }),
  });

  if (promptTextOf(running) !== prompt) throw new Error('the live pane did not carry the prompt');

  const settled = renderCard({
    ...settledCard(JSON.stringify({ prompt })),
    useDisclosure: withDisclosure(true),
  });
  if (promptTextOf(settled) !== prompt) throw new Error('the settled pane did not show the full prompt');
});

const fakeLayout = (lineOf, text) => {
  let index = 0;
  const textNode = { nodeValue: text };
  const element = {
    firstChild: textNode,
    textContent: text,
    getBoundingClientRect: () => ({ top: 0, bottom: 0 }),
  };
  element.ownerDocument = {
    createTreeWalker: () => {
      let handed = false;
      return {
        nextNode: () => {
          if (handed) return null;
          handed = true;
          return textNode;
        },
      };
    },
    createRange: () => ({
      setStart() {},
      setEnd() {},
      getBoundingClientRect: () => {

        const line = lineOf(index);
        index += 1;
        return { top: (line - 1) * 20 + 2, bottom: line * 20 - 2, left: 0, right: 10, width: 10, height: 16 };
      },
    }),
  };
  return element;
};

const wrapEvery = (perLine) => (index) => Math.floor(index / perLine) + 1;

const measureLineCutForTests = (() => {
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  const start = source.indexOf('function measureLineCut(');
  if (start < 0) throw new Error('measureLineCut is gone from client.js');
  let depth = 0;
  let index = source.indexOf('{', start);
  for (; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    else if (source[index] === '}') {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return new Function(`${source.slice(start, index + 1)}; return measureLineCut;`)();
})();

const cutOf = (length, perLine = 20) => {
  const text = 'a'.repeat(length);
  return measureLineCutForTests(fakeLayout(wrapEvery(perLine), text), 5 * 20);
};

await check('a character whose box reaches the cap is the one the ellipsis replaces', () => {

  const boundary = cutOf(100);
  if (boundary.text.length !== 100) throw new Error(`cut at ${boundary.text.length}, expected 100`);
  if (boundary.truncated) throw new Error('text ending inside the pane was reported as truncated');

  const past = cutOf(101);
  if (past.text.length !== 100) throw new Error(`cut at ${past.text.length}, expected 100`);
  if (!past.truncated) throw new Error('the first character past the cap was not replaced');

  for (const length of [120, 163, 500]) {
    const cut = cutOf(length);
    if (cut.text.length !== 100) throw new Error(`length ${length} cut at ${cut.text.length}`);
    if (!cut.truncated) throw new Error(`length ${length} was not truncated`);
  }

  const narrow = cutOf(100, 10);
  if (narrow.text.length !== 50) throw new Error(`a 10-per-line pane cut at ${narrow.text.length}`);
  if (!narrow.truncated) throw new Error('a narrower pane did not truncate');

  for (const length of [0, 1, 20, 63]) {
    const cut = cutOf(length);
    if (cut.text.length !== length) throw new Error(`length ${length} was cut to ${cut.text.length}`);
    if (cut.truncated) throw new Error(`length ${length} was reported as truncated`);
  }
});

await check('with nothing to measure, the pane falls back to a bounded five-line box', () => {

  const long = 'word '.repeat(200);
  const card = renderCard({
    phase: 'preparing',
    block: {},
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => JSON.stringify({ prompt: long }),
  });

  if (!JSON.stringify(card).includes(`已收 ${long.length} 字`)) throw new Error('the full length is not reported');
  let pane = null;
  walk(card, (node) => {
    if (node.type === 'div' && node.props?.style?.maxHeight === '116px') pane = node;
  });
  if (!pane) throw new Error('the live pane is not bounded');
  if (pane.props.style.overflow !== 'hidden') throw new Error('the live pane does not clip');
  if (pane.props.style.whiteSpace !== 'pre-wrap') throw new Error('the author line breaks were dropped');

  if (pane.props.style.maxHeight !== String(5 * 20 + 16) + 'px') throw new Error(pane.props.style.maxHeight);

  if (JSON.stringify(card).includes('data-live-prompt-cut')) throw new Error('an unmeasured pane claimed a cut');
});

await check('a short prompt is shown whole and without an ellipsis', () => {
  const card = renderCard({
    phase: 'preparing',
    block: {},
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => JSON.stringify({ prompt: 'a corgi in a hat' }),
  });
  if (promptTextOf(card) !== 'a corgi in a hat') throw new Error(promptTextOf(card));
});

await check('no render helper takes a label where it means the translator', () => {

  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  const helpers = ['renderLivePrompt', 'renderParamsDisclosure', 'renderPromptDisclosure', 'renderDisclosure'];
  for (const name of helpers) {
    const declaration = new RegExp(`function ${name}\\(([^)]*)\\)`).exec(source);
    if (!declaration) throw new Error(`${name} is not declared`);
    const params = declaration[1].split(',').map((part) => part.trim());

    if (params.includes('t') || params.includes('label')) continue;
    throw new Error(`${name}(${declaration[1]}) takes neither t nor label`);
  }

  const misdirected = [...source.matchAll(/render(LivePrompt|ParamsDisclosure)\(([^)]*)\)/g)].filter((match) =>
    /\bt\(['"]/.test(match[2]),
  );
  if (misdirected.length > 0) {
    throw new Error(`a translated string was passed where the translator belongs: ${misdirected.map((m) => m[0]).join(', ')}`);
  }
});

await check('both dictionaries carry the same keys, with no blank values', () => {

  if (registeredDictionaries.length === 0) throw new Error('no dictionary was registered');
  for (const { dict } of registeredDictionaries) {
    const { zh, en } = dict;
    const zhKeys = Object.keys(zh).sort();
    const enKeys = Object.keys(en).sort();
    const onlyEn = enKeys.filter((key) => !(key in zh));
    const onlyZh = zhKeys.filter((key) => !(key in en));
    if (onlyEn.length || onlyZh.length) {
      throw new Error(`only en: [${onlyEn.join(', ')}]; only zh: [${onlyZh.join(', ')}]`);
    }
    const blank = enKeys.filter((key) => !String(en[key]).trim() || !String(zh[key]).trim());
    if (blank.length) throw new Error(`blank values: ${blank.join(', ')}`);

    for (const gone of ['labelQualityNote', 'qualityNote']) {
      if (gone in en || gone in zh) throw new Error(`${gone} is back in the dictionary`);
    }
  }
});

await check('the settings page is defaults plus connection, with no call-parameter explainer', async () => {

  tree = mount();
  await settle();
  const text = JSON.stringify(tree);

  if (!text.includes('连接')) throw new Error('the connection heading is missing');
  if (!text.includes('默认参数')) throw new Error('the defaults heading is missing');

  for (const gone of ['画质已经是调用参数', '省略时按 high 出图']) {
    if (text.includes(gone)) throw new Error(`the call-parameter notice is back: ${gone}`);
  }

  for (const label of ['数量', '输出格式', '背景', '内容审查', '用户标识', '输出目录', '文件名', '默认尺寸', '最长边上限', '超时']) {
    if (!text.includes(label)) throw new Error(`the "${label}" row disappeared from the settings page`);
  }
});

await check('the four panels share one draft, remask the key and save changes together', async () => {
  tree = mount();
  await settle();
  const tabs = () => findAllByType('button', { role: 'tab' });
  const active = (index) => {
    const items = tabs();
    const panels = findAllByType('div', { role: 'tabpanel', hidden: false });
    assert.equal(items.length, 5);
    assert.equal(panels.length, 1);
    assert.deepEqual(items.filter((item) => item.props['aria-selected']), [items[index]]);
    assert.equal(items[index].props.tabIndex, 0);
    assert.equal(items[index].props['aria-controls'], panels[0].props.id);
    assert.equal(panels[0].props['aria-labelledby'], items[index].props.id);
  };
  const go = (index) => {
    tabs()[index].props.onClick();
    tree = rerender();
    active(index);
  };
  active(0);
  go(1);
  findByType('button', { 'aria-label': 'gpt-image-2.6-flare' }).props.onClick();
  findByText('显示').props.onClick();
  tree = rerender();
  assert.equal(findByType('input', { name: 'secret' }).props.type, 'text');
  go(2);
  findByText('1536×1024').props.onClick();
  findByType('select', { name: 'outputFormat' }).props.onChange({ target: { value: 'jpeg' } });
  go(3);
  assert.match(findByType('code').children, /日落\.jpg$/);
  findByType('button', { title: '{index}' }).props.onClick();
  tree = rerender();
  assert.match(findByType('code').children, /日落1\.jpg$/);
  go(4);
  const switches = findAllByType('input', { role: 'switch' });
  assert.equal(switches.length, 3);
  switches[1].props.onChange({ target: { checked: false } });
  go(0);
  assert.equal(findByType('fieldset', { className: 'ig-form' }).props.hidden, true);
  assert.ok(findByType('input', { type: 'radio', value: 'minimal' }));
  go(1);
  assert.equal(findByType('input', { name: 'secret' }).props.type, 'password');
  assert.equal(findByType('input', { name: 'model' }).props.value, 'gpt-image-2.6-flare');
  assert.ok(findByText('有未保存的修改'));
  go(2);
  assert.equal(findByText('1536×1024').props['aria-pressed'], true);
  assert.equal(findByType('input', { type: 'range' }).props.disabled, true);
  await findByText('保存').props.onClick();
  const saved = Object.fromEntries(mutations.at(-1).ops.map(({ path, value }) => [path[0], value]));
  assert.equal(Object.hasOwn(saved, 'theme'), false);
  assert.equal(saved.model, 'gpt-image-2.6-flare');
  assert.equal(saved.defaultResolution, '1536x1024');
  assert.equal(saved.fileNameFormat, '{time}-{prompt}{index}');
  assert.equal(saved.sendsOutputCompression, false);
});

await check('reload confirms a dirty draft, cancellation and a failed read both preserve it', async () => {
  const original = settingsApi.describe;
  try {
    await openSettingsTab('模型连接');
    await pump();
    // This fixture schedules the initial read on every render. Hold those background
    // reads so they cannot overwrite the draft while we exercise the explicit action.
    settingsApi.describe = () => new Promise(() => {});
    const model = () => findByType('input', { name: 'model' }).props;
    const click = (label) => { findByText(label).props.onClick(); tree = rerender(); };
    model().onChange({ target: { value: 'draft-model' } });
    tree = rerender();
    click('重新读取');
    assert.ok(findByText('放弃未保存的修改并重新读取？'));
    click('取消');
    assert.equal(model().value, 'draft-model');
    assert.ok(!findByText('放弃并重新读取'));
    click('重新读取');
    settingsApi.describe = async () => { throw new Error('offline during reload'); };
    await findByText('放弃并重新读取').props.onClick();
    settingsApi.describe = () => new Promise(() => {});
    tree = rerender();
    assert.ok(findByText('offline during reload'));
    assert.equal(model().value, 'draft-model');
    assert.equal(findByText('保存').props.disabled, false);
    click('重新读取');
    settingsApi.describe = original;
    await findByText('放弃并重新读取').props.onClick();
    tree = rerender();
    assert.equal(model().value, describeValue.namespaces[0].value.model);
    assert.ok(!findByText('有未保存的修改'));
  } finally { settingsApi.describe = original; }
});

await check('a missing model inherits the host default while an explicitly cleared model stays empty', async () => {
  const row = describeValue.namespaces[0];
  const original = row.value;
  try {
    row.value = { ...original };
    delete row.value.model;
    await openSettingsTab('模型连接');
    const model = () => findByType('input', { name: 'model' }).props;
    assert.equal(model().value, 'gpt-image-2.6-flare');
    model().onChange({ target: { value: '' } });
    tree = rerender();
    assert.equal(model().value, '');
    assert.ok(findByText('生成图片前，请先填写模型。'));
  } finally { row.value = original; }
});

await check('missing connection fields link to their inputs without blocking unrelated defaults', async () => {
  for (const [name, label] of [['secret', 'API 密钥'], ['apiUrl', 'API 地址'], ['model', '模型']]) {
    tree = mount();
    await settle();
    findByType('input', { name }).props.onChange({ target: { value: ' ' } });
    findByText('默认参数').props.onClick();
    tree = rerender();
    assert.equal(findByText('保存').props.disabled, false);
    const setup = () => findByText(`生成图片前，请先填写${label}。`);
    assert.ok(setup(), `missing setup link for ${name}`);
    chooseTab('主题设置');
    assert.ok(setup(), `missing setup link on the first tab for ${name}`);
    setup().props.onClick();
    tree = rerender();
    assert.equal(findByText('模型连接').props['aria-selected'], true);
    let focused;
    tree.props.ref.current = { querySelector: selector => ({ focus() { focused = selector; } }) };
    setup().props.onClick();
    assert.equal(focused, `[name="${name}"]`);
  }
});

await check('keyboard navigation wraps and cross-panel validation points to the invalid control', async () => {
  tree = mount();
  await settle();
  const navigate = (key, expected) => {
    let focused, prevented;
    const targets = findAllByType('button', { role: 'tab' }).map((_, i) => ({ focus() { focused = i; } }));
    findByType('div', { role: 'tablist' }).props.onKeyDown({
      key, preventDefault() { prevented = true; }, currentTarget: { querySelectorAll: () => targets },
    });
    tree = rerender();
    assert.equal(focused, expected);
    assert.equal(prevented, true);
    assert.equal(findAllByType('button', { role: 'tab' })[expected].props['aria-selected'], true);
  };
  navigate('ArrowLeft', 4);
  navigate('ArrowRight', 0);
  navigate('ArrowRight', 1);
  navigate('End', 4);
  findByType('input', { name: 'requestTimeoutSec' }).props.onChange({ target: { value: '25' } });
  navigate('Home', 0);
  assert.equal(findByText('保存'), null);
  findByText('前往「高级设置」').props.onClick();
  tree = rerender();
  const field = findByType('input', { name: 'requestTimeoutSec' });
  assert.equal(findByText('高级设置').props['aria-selected'], true);
  assert.equal(findByText('保存').props.disabled, true);
  assert.equal(field.props['aria-invalid'], true);
  assert.ok(field.props['aria-describedby'].includes(findByText('超时须在 30 到 2,147,483 秒之间。').props.id));
  field.props.onChange({ target: { value: '45' } });
  tree = rerender();
  assert.equal(findByText('保存').props.disabled, false);
  assert.ok(!findByType('div', { role: 'alert' }));
});

await check('settings no longer offer or request image record deletion', async () => {
  tree = mount();
  await settle();
  assert.doesNotMatch(JSON.stringify(tree), /清除图片记录|Clear image records/);
  assert.doesNotMatch(source, /clear-records|RECORDS_ROUTE|\/dsh-image-generation\/(records|file)/);
});

await check('no component can skip a hook on some renders', () => {
  // React #310 (rendered fewer hooks than expected) comes from a hook called inside a branch.
  // A component that mounts and unmounts is fine, since it owns its own hook scope, so what
  // matters is only that no hook call sits under a condition INSIDE one component. That is a
  // property of the source, so it is read there rather than inferred from a render.
  const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8');
  const lines = source.split('\n');
  const HOOK = /\b(useState|useEffect|useLayoutEffect|useCallback|useRef|useLanguage)\s*\(/;
  const offenders = [];
  let depth = 0;
  let conditional = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    // Track whether the current nesting is under a branch or a short circuit. `&&` and `?`
    // are counted as openers until the statement ends.
    if (/^\s*(if|else|\} else)\b/.test(line)) conditional += 1;
    if (HOOK.test(line) && conditional > 0) offenders.push(`${index + 1}: ${line.trim()}`);
    depth += (line.match(/\{/g) ?? []).length - (line.match(/\}/g) ?? []).length;
    // A branch closes when its block does.
    if (conditional > 0 && depth <= 0) conditional = 0;
    if (/;\s*$/.test(line) && !/\{\s*$/.test(line)) conditional = 0;
  }
  if (offenders.length > 0) throw new Error(`hooks under a condition: ${offenders.join(' | ')}`);
});

await check('no render path falls back to the error card for ordinary input', () => {
  // The fallback is a last resort. Seeing it for a normal call is the "obviously broken"
  // outcome: the user gets a card that says it failed instead of their picture.
  const ordinary = [
    ['preparing', { phase: 'preparing', block: {}, useDisclosure: withDisclosure(false), useToolCallArgumentsPartial: () => '{"prompt":"hi"' }],
    ['started', { phase: 'start', block: { argsRaw: '{"prompt":"hi"}' }, useDisclosure: withDisclosure(false) }],
    ['settled', { phase: 'result', block: { call: { argsRaw: '{"prompt":"hi"}' }, meta: { images: [{ url: '/f/a.png', path: 'a.png' }] } }, useDisclosure: withDisclosure(false) }],
    ['settled empty', { phase: 'result', block: { call: { argsRaw: '{"prompt":"hi"}' }, meta: {} }, useDisclosure: withDisclosure(false) }],
  ];
  for (const [label, props] of ordinary) {
    const text = JSON.stringify(renderCard(props));
    if (text.includes('这张卡片渲染失败') || text.includes('could not be drawn')) {
      throw new Error(`${label} fell back to the error card`);
    }
    if (!text.includes('图片生成')) throw new Error(`${label} lost the card title`);
  }
});

await check('every label the card can show resolves to real text', async () => {
  // A raw key or an empty string reaches the screen as visible nonsense. Both languages are
  // rendered so a key present in only one table is caught here as well as by the dictionary
  // comparison.
  for (const locale of ['zh-CN', 'en-US']) {
    setLocale(locale);
    const paths = [
      { phase: 'preparing', block: {}, useDisclosure: withDisclosure(false), useToolCallArgumentsPartial: () => '{"prompt":"hi","quality":"max","count":2,"background":"opaque","images":["a.png"]}' },
      { phase: 'result', block: { call: { argsRaw: '{"prompt":"hi","quality":"max","count":2,"background":"opaque","location":"/tmp"}' }, meta: { images: [{ url: '/f/a.png', path: 'a.png' }] } }, useDisclosure: withDisclosure(true) },
    ];
    for (const path of paths) {
      tree = renderCard(path);
      // Only VISIBLE text is checked. Matching the serialized tree would also match the
      // `key` props the card sets, which is a false positive: a key is not rendered.
      const shown = [];
      walk(tree, (node) => {
        const children = node.props?.children;
        if (typeof children === 'string') shown.push(children);
        else if (Array.isArray(children)) children.filter((child) => typeof child === 'string').forEach((child) => shown.push(child));
      });
      const visible = shown.join('\n');
      // A label that never translated appears as its own key, which is always camelCase.
      for (const key of ['livePrompt', 'receivedChars', 'expandPrompt', 'expandParams', 'paramQuality', 'paramCount', 'paramBackground', 'paramLocation', 'paramImages', 'paramMask', 'paramFiles', 'cardTitle', 'running', 'imageAlt']) {
        if (visible.includes(key)) throw new Error(`${locale}: the key ${key} reached the card as visible text`);
      }
      // And no value may render as the string "undefined" or "NaN".
      if (/\bundefined\b|\bNaN\b/.test(visible)) throw new Error(`${locale}: a value rendered as undefined or NaN`);
    }
  }
  setLocale('zh-CN');
  tree = mount();
  await settle();
});

await check('the live pane never clips without saying so', () => {
  // The inverse of the clamp: a pane that hides text must announce it with the ellipsis, and
  // a pane that shows everything must not. Both directions are checked because an ellipsis
  // on complete text is just as wrong as a silent cut.
  const short = renderCard({ phase: 'preparing', block: {}, useDisclosure: withDisclosure(false), useToolCallArgumentsPartial: () => '{"prompt":"short"}' });
  if (JSON.stringify(short).includes('data-live-prompt-cut')) {
    throw new Error('an ellipsis was drawn on text that fits');
  }
  // With no layout engine the cut cannot run, so the pane must still be bounded and clipped
  // by its style rather than relying on the measurement.
  let pane = null;
  walk(short, (node) => {
    if (node.type === 'div' && typeof node.props?.style?.maxHeight === 'string' && node.props.style.maxHeight.endsWith('px')) pane = node;
  });
  if (!pane) throw new Error('the live pane has no height bound at all');
  if (pane.props.style.overflow !== 'hidden') throw new Error('the live pane does not clip');
});

await check('the card keeps its own layout when the prompt is enormous', () => {
  // A 32000-character prompt is legal. It must not push the frames off screen or blow up the
  // tree: the live pane is a single node carrying the text, not one node per character.
  const huge = 'x'.repeat(32000);
  const card = renderCard({ phase: 'preparing', block: {}, useDisclosure: withDisclosure(false), useToolCallArgumentsPartial: () => JSON.stringify({ prompt: huge }) });
  let nodes = 0;
  walk(card, () => {
    nodes += 1;
  });
  if (nodes > 60) throw new Error(`the card rendered ${nodes} nodes for one prompt`);
  renderCard(settledCard(JSON.stringify({ prompt: huge }), { images: [{ path: '/a.png' }] }));
  assert.ok(findAllByType('div').some(({ props }) => props.style?.width === 260 && props.style.maxWidth === '100%'));
  assert.ok(findAllByType('div').some(({ props }) => props.style?.aspectRatio === '1' && props.style.overflow === 'hidden'));
});

await check('the card gets its translator from the language hook, not from the module scope', () => {
  const card = renderCard({
    phase: 'preparing',
    block: { argsRaw: JSON.stringify({ prompt: 'hello', mode: 'edit' }) },
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => '{"prompt":"hello"',
  });
  const text = JSON.stringify(card);
  if (text.includes('This card could not be drawn')) {
    throw new Error('the card fell into its own error boundary instead of rendering');
  }

  if (!text.includes('提示词')) throw new Error('the live label did not translate');
  if (!text.includes('已收 5 字')) throw new Error('the received-count label did not translate');
  if (/undefined|NaN/.test(text)) throw new Error('a broken translator leaked into the card');
});

await check('every locale renders the card without falling into the boundary', () => {

  for (const locale of ['zh-CN', 'en-US']) {
    setLocale(locale);
    const card = renderCard({
      phase: 'preparing',
      block: { argsRaw: JSON.stringify({ prompt: 'hello', mode: 'edit' }) },
      useDisclosure: withDisclosure(false),
      useToolCallArgumentsPartial: () => '{"prompt":"hello"',
    });
    const text = JSON.stringify(card);
    if (text.includes('could not be drawn') || text.includes('渲染失败')) {
      throw new Error(`${locale}: the card fell into its error boundary`);
    }
    const label = locale === 'zh-CN' ? '提示词' : 'Prompt';
    if (!text.includes(label)) throw new Error(`${locale}: the live label is missing`);
  }
  setLocale('zh-CN');
  tree = mount();
});

await check('the prompt stays readable across the whole call, phase by phase', () => {

  const full = JSON.stringify({ prompt: '把喵改造成汪', mode: 'edit' });
  const steps = [
    { phase: 'preparing', block: {}, partial: '{"prompt":"把喵改造成汪"' },

    { phase: 'start', block: { argsRaw: full }, partial: '' },
    { phase: 'start', block: { argsRaw: full } },
    { phase: 'result', block: { call: { argsRaw: full }, meta: { images: [] } } },
  ];
  for (const step of steps) {
    const card = renderCard({
      phase: step.phase,
      block: step.block,
      useDisclosure: withDisclosure(false),
      useToolCallArgumentsPartial: () => step.partial,
    });
    const shown = promptTextOf(card);
    const hasDisclosure = Boolean(disclosureButton(card, '展开提示词'));
    if (!shown && !hasDisclosure) {
      throw new Error(
        `phase ${step.phase} (partial ${JSON.stringify(step.partial ?? null)}) showed neither the prompt nor a disclosure`,
      );
    }
  }

  const middle = renderCard({
    phase: 'start',
    block: { argsRaw: full },
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => '',
  });
  if (promptTextOf(middle) !== '把喵改造成汪') throw new Error(`mid-call showed "${promptTextOf(middle)}"`);
});

await check('the live prompt appears in the preparing phase, which is the one that carries it', () => {

  const phases = ['preparing', 'start', 'result'];
  const seen = {};
  for (const phase of phases) {
    const card = renderCard({
      phase,
      block: {},
      useDisclosure: withDisclosure(false),
      useToolCallArgumentsPartial: () => '{"prompt":"a corgi',
    });
    seen[phase] = promptTextOf(card);
  }
  if (seen.preparing !== 'a corgi') throw new Error(`preparing showed "${seen.preparing}"`);
  if (seen.start !== 'a corgi') throw new Error(`start showed "${seen.start}"`);

  if (seen.result !== '') throw new Error(`result showed "${seen.result}"`);

  for (const phase of phases) {
    const card = renderCard({
      phase,
      block: { call: { argsRaw: '{"prompt":"settled text"}' }, argsRaw: '{"prompt":"settled text"}' },
      useDisclosure: withDisclosure(false),
      useToolCallArgumentsPartial: () => '{"prompt":"live text"}',
    });
    if (!JSON.stringify(card).includes('展开提示词') && !promptTextOf(card)) {
      throw new Error(`phase ${phase} rendered neither a live prompt nor a disclosure`);
    }
  }
});

await check('the streaming prompt is shown outright, not hidden behind a toggle', () => {

  const running = renderCard({
    phase: 'preparing',
    block: {},
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => '{"prompt":"a corgi in a',
  });
  if (promptTextOf(running) !== 'a corgi in a') throw new Error(`the live prompt is not visible: "${promptTextOf(running)}"`);
  const text = JSON.stringify(running);
  if (!text.includes('生成中')) throw new Error('the live label is missing');
  if (disclosureButton(running, '展开提示词')) throw new Error('the live prompt was put behind a toggle');
});

await check('the live prompt and its count grow as the arguments stream', () => {
  const partials = ['{"prompt":"a', '{"prompt":"a corgi', '{"prompt":"a corgi in a hat"}'];
  const seen = [];
  for (const partial of partials) {
    const card = renderCard({
      phase: 'preparing',
      block: {},
      useDisclosure: withDisclosure(false),
      useToolCallArgumentsPartial: () => partial,
    });
    seen.push(promptTextOf(card));
  }
  if (seen.join('|') !== 'a|a corgi|a corgi in a hat') throw new Error(seen.join('|'));
});

await check('the prompt collapses into a toggle once the call settles', () => {
  const running = renderCard({
    phase: 'preparing',
    block: {},
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => '{"prompt":"a corgi in a hat"}',
  });
  if (promptTextOf(running) !== 'a corgi in a hat') throw new Error('the live prompt was not shown');

  const settled = renderCard({
    ...settledCard(JSON.stringify({ prompt: 'a corgi in a hat' })),
    useDisclosure: withDisclosure(false),
  });
  if (disclosureButton(settled, '展开提示词')) {

  } else {
    throw new Error('the settled prompt did not collapse');
  }
  if (promptTextOf(settled) !== '') throw new Error('the settled prompt stayed visible');
});

await check('the running card shows the prompt from the streamed arguments', () => {

  const running = renderCard({
    phase: 'preparing',
    block: {},
    useDisclosure: withDisclosure(true),
    useToolCallArgumentsPartial: () => '{"prompt":"a corgi in a',
  });
  if (!JSON.stringify(running).includes('生成中')) throw new Error('the running state is missing');
  const listed = JSON.stringify(running);

  if (!/提示词/.test(listed)) throw new Error('the prompt block is missing while running');

  if (!/已收 12 字/.test(listed)) throw new Error(`the received count is missing: ${listed.slice(0, 200)}`);
  if (promptTextOf(running) !== 'a corgi in a') throw new Error(`the partial prompt read "${promptTextOf(running)}"`);
});

await check('a half-written argument document is salvaged without inventing fields', () => {
  const running = renderCard({
    phase: 'preparing',
    block: {},
    useDisclosure: withDisclosure(true),

    useToolCallArgumentsPartial: () => '{"prompt":"a cat","resolution":"1536x86',
  });
  if (promptTextOf(running) !== 'a cat') throw new Error(promptTextOf(running));
  const listed = JSON.stringify(running);
  if (!listed.includes('尺寸: 1536x86')) throw new Error('the streamed size prefix is missing');
  if (listed.includes('张数:')) throw new Error('a count nobody wrote was invented');
  if (listed.includes('背景:')) throw new Error('a background nobody wrote was invented');
});

await check('a huge incomplete argument cannot overflow or hide the streamed prompt', () => {
  const prompt = '猫说："你好"\nC:\\images';
  const raw = JSON.stringify({ prompt }).slice(0, -1) + ',"location":"' + 'a'.repeat(10_000_000) + '\\';
  const card = renderCard({ phase: 'preparing', block: { argsRaw: raw } });
  assert.equal(promptTextOf(card), prompt);
  assert.ok(findByType('div', { role: 'progressbar' }));
});

await check('the running card falls back to argsRaw without the arguments hook', () => {
  const running = renderCard({
    phase: 'preparing',
    block: { argsRaw: JSON.stringify({ prompt: 'from the block' }) },
    useDisclosure: withDisclosure(true),
  });
  if (promptTextOf(running) !== 'from the block') throw new Error('the block argsRaw fallback did not render');
});

await check('a throwing arguments hook does not blank the running card', () => {
  const running = renderCard({
    phase: 'preparing',
    block: { argsRaw: JSON.stringify({ prompt: 'still here' }) },
    useDisclosure: withDisclosure(false),
    useToolCallArgumentsPartial: () => {
      throw new Error('slot dispatch went wrong');
    },
  });
  if (!JSON.stringify(running).includes('生成中')) throw new Error('a throwing hook blanked the card');

  if (promptTextOf(running) !== 'still here') throw new Error(`showed "${promptTextOf(running)}"`);
});

await check('the parameters disclosure lists only the arguments that were passed', () => {
  const card = renderCard({
    phase: 'result',
    block: {
      call: {
        name: 'generate_image',
        argsRaw: JSON.stringify({ prompt: 'a cat', resolution: '1536x1024', quality: 'max', count: 2 }),
      },
      meta: { images: [{ url: '/f/a.png', path: '/a.png', bytes: 10 }] },
    },
    useDisclosure: withDisclosure(true),
  });
  const text = JSON.stringify(card);
  if (!/参数/.test(text)) throw new Error('the parameters disclosure is missing');
  if (!text.includes('尺寸: 1536x1024')) throw new Error('the size is missing');
  if (!text.includes('画质: max')) throw new Error('the quality is missing');
  if (!text.includes('张数: 2')) throw new Error('the count is missing');

  if (text.includes('背景:')) throw new Error('an unpassed background was invented');
  if (text.includes('位置:')) throw new Error('an unpassed location was invented');
});

await check('size reflects the recorded effective value, never an invented auto default', () => {
  const card = renderCard({
    phase: 'result',
    block: {
      call: { name: 'generate_image', argsRaw: JSON.stringify({ prompt: 'a cat' }) },
      meta: { images: [], size: '1536x1024' },
    },
    useDisclosure: withDisclosure(true),
  });
  const text = JSON.stringify(card);
  assert.match(text, /尺寸: 1536x1024/);
  const missing = renderCard({ ...settledCard('{"prompt":"x"}'), useDisclosure: withDisclosure(true) });
  assert.match(JSON.stringify(missing), /尺寸: 使用设置默认值/);
  const explicit = renderCard({ ...settledCard('{"prompt":"x","resolution":"auto"}'), useDisclosure: withDisclosure(true) });
  assert.match(JSON.stringify(explicit), /尺寸: auto/);

  if (text.includes('写盘文件')) throw new Error('a file count was listed for an empty result');
});

await check('a settled card with nothing to list shows no parameters button', () => {
  const card = renderCard({
    phase: 'result',
    block: { call: null, meta: { images: [] } },
    useDisclosure: withDisclosure(false),
  });
  if (JSON.stringify(card).includes('参数')) throw new Error('an empty card offered a parameters panel');
});

await check('the settled card carries the prompt behind a collapsed disclosure', () => {
  const settled = renderCard({
    ...settledCard(JSON.stringify({ prompt: 'a corgi in a hat' })),
    useDisclosure: withDisclosure(false),
  });
  const text = JSON.stringify(settled);
  if (!text.includes('展开提示词')) throw new Error('the disclosure is missing from the settled card');
  if (!text.includes('(16)')) throw new Error('the prompt length is not shown');
  if (text.includes('a corgi in a hat')) throw new Error('the prompt was shown while collapsed');
});

await check('opening the disclosure reveals the prompt the call actually used', () => {
  const opened = renderCard({
    ...settledCard(JSON.stringify({ prompt: 'a corgi in a hat' })),
    useDisclosure: withDisclosure(true),
  });
  if (promptTextOf(opened) !== 'a corgi in a hat') throw new Error(`rendered "${promptTextOf(opened)}"`);
  let toggle = null;
  walk(opened, (node) => {
    if (node.type === 'button' && node.props?.['aria-expanded'] === 'true') toggle = node;
  });
  if (!toggle) throw new Error('the toggle does not report its expanded state');
  if (typeof toggle.props.onClick !== 'function') throw new Error('the toggle has no handler');
});

await check('a truncated call head still leaves argsRaw usable', () => {

  const truncated = renderCard({
    phase: 'result',
    block: { call: null, argsRaw: JSON.stringify({ prompt: 'from the block' }), meta: { images: [] } },
    useDisclosure: withDisclosure(true),
  });
  if (promptTextOf(truncated) !== 'from the block') throw new Error(promptTextOf(truncated));
});

await check('the toggle reaches the harness hook when one is provided', () => {
  let toggled = 0;
  renderCard({
    ...settledCard(JSON.stringify({ prompt: 'x' })),
    useDisclosure: () => ({
      expanded: false,
      setExpanded() {},
      toggle: () => {
        toggled += 1;
      },
    }),
  });
  let button = null;
  walk(tree, (node) => {
    if (node.type === 'button' && node.props?.['aria-expanded'] === 'false') button = node;
  });
  if (!button) throw new Error('no toggle was rendered');
  button.props.onClick();
  if (toggled !== 1) throw new Error(`the harness hook was called ${toggled} times`);
});

await check('a card without the harness hook still opens on its own', () => {

  const bare = renderCard(settledCard(JSON.stringify({ prompt: 'a corgi in a hat' })));
  const button = disclosureButton(bare, '展开提示词');
  if (!button) throw new Error('no prompt toggle without the hook');
  if (button.props['aria-expanded'] !== 'false') throw new Error('the fallback started expanded');
  button.props.onClick();
  if (promptTextOf(rerenderCard()) !== 'a corgi in a hat') throw new Error('the fallback expansion did not take effect');
});

await check('a throwing or malformed disclosure hook does not blank the card', () => {
  const throwing = renderCard({
    ...settledCard(JSON.stringify({ prompt: 'still here' })),
    useDisclosure: () => {
      throw new Error('slot dispatch went wrong');
    },
  });
  if (!JSON.stringify(throwing).includes('展开提示词')) throw new Error('a throwing hook blanked the card');

  const recovered = disclosureButton(throwing, '展开提示词');
  if (!recovered) throw new Error('a throwing hook removed the toggle');
  recovered.props.onClick();
  if (promptTextOf(rerenderCard()) !== 'still here') throw new Error('a throwing hook broke the fallback');

  renderCard({
    ...settledCard(JSON.stringify({ prompt: 'still here' })),
    useDisclosure: () => ({ expanded: 'yes', toggle: 'not a function' }),
  });
  const button = disclosureButton(tree, '展开提示词');
  if (!button) throw new Error('a malformed hook removed the toggle');
  if (button.props['aria-expanded'] !== 'false') throw new Error('a malformed hook was trusted as expanded');
  button.props.onClick();
  if (promptTextOf(rerenderCard()) !== 'still here') throw new Error('a malformed hook broke the fallback');
});

await check('an empty, missing, or unparseable prompt hides the disclosure', () => {
  const raws = [JSON.stringify({ prompt: '' }), JSON.stringify({}), 'not json at all', undefined, null];
  for (const argsRaw of raws) {
    const card = renderCard({ ...settledCard(argsRaw), useDisclosure: withDisclosure(false) });
    if (JSON.stringify(card).includes('展开提示词')) {
      throw new Error(`an empty prompt still rendered a disclosure for ${String(argsRaw)}`);
    }
  }
});

await check('a very long prompt is bounded rather than stretching the card', () => {
  const long = 'x'.repeat(20000);
  const card = renderCard({
    ...settledCard(JSON.stringify({ prompt: long })),
    useDisclosure: withDisclosure(true),
  });
  let pane = null;
  walk(card, (node) => {
    if (node.type === 'div' && node.props?.style?.whiteSpace === 'pre-wrap') pane = node;
  });
  if (!pane) throw new Error('the long prompt did not render');
  if (pane.props.style.maxHeight !== 260) throw new Error('the long prompt is unbounded');
  if (pane.props.style.overflowY !== 'auto') throw new Error('the long prompt cannot scroll');
  if (promptTextOf(card) !== long) throw new Error('the long prompt was truncated');
});

await check('the disclosure sits below the frames it produced', () => {

  const card = renderCard({
    phase: 'result',
    block: {
      call: { argsRaw: JSON.stringify({ prompt: 'a corgi in a hat' }) },
      meta: { images: [{ url: '/f/a.png', path: '/a.png', bytes: 10 }] },
    },
    useDisclosure: withDisclosure(false),
  });
  let seen = 0;
  let imageAt = -1;
  let disclosureAt = -1;

  const ownText = (node) =>
    (Array.isArray(node.props?.children) ? node.props.children : [node.props?.children])
      .filter((child) => typeof child === 'string')
      .join('');
  walk(card, (node) => {
    seen += 1;
    if (node.type === 'img' && imageAt < 0) imageAt = seen;
    if (disclosureAt < 0 && ownText(node).includes('展开提示词')) disclosureAt = seen;
  });
  if (imageAt < 0) throw new Error('no image was rendered');
  if (disclosureAt < 0) throw new Error('no disclosure was rendered');
  if (disclosureAt < imageAt) throw new Error(`the disclosure precedes the image (${disclosureAt} < ${imageAt})`);
});

await check('1.2.4 results use the raw path on the first render and for both sidebar buttons', () => {
  const path = 'D:\\作品 #1\\海报..v1 %20+&.png';
  const opened = [];
  const meta = { images: [{ path, url: '/dsh-image-generation/file/wrong.png', bytes: 10 }] };
  renderCard({ phase: 'result', block: { call: null, meta }, openFile: (arg) => opened.push(arg) });
  const [img] = findAllByType('img');
  const url = new URL(img.props.src);
  assert.equal(url.pathname, '/apps/dsh/api/file');
  assert.equal(url.searchParams.get('path'), path);
  assert.ok(url.searchParams.get('load'));
  assert.ok(!url.searchParams.has('v'));
  assert.equal(img.props.loading, 'lazy');
  assert.equal(img.props.decoding, 'async');
  assert.equal(img.props.style.objectFit, 'contain');
  assert.equal(findAllByType('a').length, 0);
  for (const button of findAllByType('button', { title: path })) button.props.onClick();
  assert.deepEqual(opened, [path, path]);
  assert.ok(!JSON.stringify(tree).includes('wrong.png'));
});

await check('each image opens in the sidebar and reveals its own unencoded path on the host only on click', async () => {
  const paths = ['D:\\作品 #1\\同名 %20+&.png', '/A/同名 %20+&.png'];
  const opened = [], revealed = [];
  desktopFiles.canOpen = async () => ({ ok: true, value: true });
  desktopFiles.open = async (request, signal) => {
    signal.throwIfAborted();
    revealed.push(request);
    return { ok: true, value: { opened: true } };
  };
  renderCard({ ...settledCard('{}', { images: paths.map(path => ({ path })) }), openFile: path => opened.push(path) });
  assert.deepEqual(revealed, []);
  for (const [index, item] of previews.entries()) {
    item.active = true;
    item.setState = update => Object.assign(item.state, update);
    item.state.status = 'ready';
    tree = item.render();
    assert.deepEqual(findAllByType('button', { className: 'ig-action' }).map(b => b.children), ['打开文件夹', '复制路径']);
    findByType('button', { className: 'ig-name' }).props.onClick();
    const reveal = findByText('打开文件夹').props.onClick;
    await Promise.all([reveal(), reveal()]);
    assert.equal(item.state.notice, null);
    assert.equal(item.state.openingFolder, false);
    assert.equal(opened[index], paths[index]);
  }
  assert.deepEqual(revealed, paths.map(path => ({ path, action: 'reveal' })));
});

await check('folder errors keep the path and retry; a disposed card cannot launch the file manager', async () => {
  const path = '/saved/海报.png';
  renderCard(settledCard('{}', { images: [{ path }] }));
  const item = previews[0];
  item.active = true;
  item.setState = update => Object.assign(item.state, update);
  item.state.status = 'slow';
  let calls = 0;
  desktopFiles.open = async () => { calls++; return { ok: false }; };
  desktopFiles.canOpen = async () => ({ ok: true, value: false });
  await item.openFolder();
  assert.equal(calls, 0);
  assert.equal(item.state.notice, 'folderUnavailable');
  desktopFiles.canOpen = async () => ({ ok: true, value: true });
  await item.openFolder();
  assert.equal(item.state.notice, 'folderFailed');
  tree = item.render();
  assert.ok(findByText(path) && findByText('重试') && findByText('复制路径'));
  const pending = item.openFolder();
  item.componentWillUnmount();
  await pending;
  assert.equal(calls, 1);
  delete desktopFiles.canOpen;
  delete desktopFiles.open;
});

await check('a result-only child can replay mixed JSON metadata in order, without guessing paths', () => {
  const images = [{ path: '/A/same.gif' }, { url: '/old' }, { path: 'relative.png' }, null,
    { path: '/B/same.gif', url: '/old' }, { path: '/A/same.gif' }];
  const meta = JSON.stringify({ images });
  renderCard({ phase: 'result', sessionId: 'child', block: { call: null, meta } });
  assert.deepEqual(findAllByType('img').map((img) => new URL(img.props.src).searchParams.get('path')),
    ['/A/same.gif', '/B/same.gif', '/A/same.gif']);
  assert.match(JSON.stringify(tree), /6 张图片/);
  assert.match(JSON.stringify(tree), /旧记录缺少原图路径/);
  assert.match(JSON.stringify(tree), /当前无法使用侧栏预览/);
  assert.ok(!findByText('重试'));
  renderCard({ phase: 'result', block: { meta: JSON.stringify(meta) } });
  assert.equal(findAllByType('img').length, 0);
});

await check('generation errors keep the provider summary and never fetch an image from error text', () => {
  const card = renderCard({ phase: 'result', block: { isError: true, content: [{ type: 'text', text: '拒绝 /test.png' }],
    meta: { images: [{ path: '/bad.png' }] } } });
  assert.match(JSON.stringify(card), /生成失败/);
  assert.match(JSON.stringify(card), /拒绝 \/test.png/);
  assert.doesNotMatch(JSON.stringify(card), /0 张图片|预览暂不可用/);
  assert.equal(findAllByType('img').length, 0);
});

await check('cancellation, interruption and timeout are not generic failures or stale loading states', () => {
  const cases = [
    [{ error: { name: 'AbortError', code: 'ABORTED' } }, '已取消', 'Cancelled'],
    [{ error: { code: 'ABORTED_BEFORE_DISPATCH' } }, '已取消', 'Cancelled'],
    [{ error: { name: 'Interrupted', code: 'interrupted' } }, '已中断', 'Interrupted'],
    [{ content: [{ type: 'text', text: 'Error: Image generation timed out after 30 seconds.' }] }, '生成超时', 'Generation timed out'],
    [{ error: { name: 'TimeoutError' } }, '生成超时', 'Generation timed out'],
    [{ content: [{ type: 'text', text: 'Error: Image API answered HTTP 504: upstream timeout' }] }, '生成超时', 'Generation timed out'],
    [{ content: [{ type: 'text', text: 'Error: Image generation was cancelled before the endpoint answered.' }] }, '已取消', 'Cancelled'],
  ];
  try {
    for (const locale of ['zh-CN', 'en-US']) {
      setLocale(locale);
      for (const [data, zh, en] of cases) {
        const block = { kind: 'tool-result', isError: true, call: null, meta: { images: [{ path: '/stale.png' }] }, ...data };
        const card = renderCard({ phase: 'result', block });
        const label = locale === 'zh-CN' ? zh : en;
        assert.ok(JSON.stringify(card).includes(label), label);
        assert.doesNotMatch(JSON.stringify(card), /生成中|生成失败|0 张图片|generating\.\.\.|Generation failed|stale\.png/);
        assert.equal(findAllByType('img').length, 0);
      }
    }
  } finally { setLocale('zh-CN'); }
});

await check('failed call preserves multiline diagnostics, saved paths and arguments without starting a preview', () => {
  const block = {
    isError: true, error: { reason: 'disk full', code: 'ENOSPC' },
    call: { argsRaw: '{"prompt":"original","count":2,"format":"png"}' },
    content: [null, { type: 'text', text: '  ' }, { type: 'text', text: 'Error: Image save failed. Saved 1 of 2 images.' },
      { type: 'image', attachment: { path: '/ignore.png' } }, { type: 'text', text: 'Saved paths:\nD:\\图\\Bearer Project\\first.png' }],
  };
  renderCard({ phase: 'result', block, useDisclosure: withDisclosure(true), useToolCallArgumentsPartial: () => '{"prompt":"wrong"}' });
  const text = JSON.stringify(tree);
  assert.match(text, /保存失败/);
  assert.match(text, /disk full/);
  assert.match(text, /1 of 2/);
  assert.match(text, /first\.png/);
  assert.match(text, /Bearer Project/);
  assert.match(text, /original/);
  assert.match(text, /张数: 2/);
  assert.doesNotMatch(text, /wrong|ignore\.png|预览暂不可用|写盘文件|生成中/);
  assert.equal(findAllByType('img').length, 0);
  const details = findByType('div', { role: 'alert' });
  assert.equal(details.props.style.whiteSpace, 'pre-wrap');
  assert.equal(details.props.style.overflowY, 'auto');
});

await check('a missing or malformed diagnostic cannot erase a later useful error or crash the card', () => {
  for (const [data, expected] of [
    [{ content: [{ type: 'text', text: '' }, { type: 'text', text: 'HTTP 429' }] }, 'HTTP 429'],
    [{ error: { message: 'permission denied' } }, 'permission denied'],
    [{ error: { code: 'BAD_INPUT' } }, 'BAD_INPUT'],
    [{ content: [{ get type() { throw Error('bad block'); } }, { type: 'text', text: 'provider reason' }] }, 'provider reason'],
    [{ meta: { get summary() { throw Error('bad meta'); } } }, '未提供错误详情'],
    [{ meta: JSON.stringify({ summary: 'gateway unavailable' }) }, 'gateway unavailable'],
  ]) {
    const card = renderCard({ phase: 'result', block: { isError: true, ...data } });
    const text = JSON.stringify(card);
    assert.ok(text.includes(expected), expected);
    assert.doesNotMatch(text, /这张卡片渲染失败|0 张图片|undefined|\[object Object\]/);
  }
});

await check('a result recovers from a broken call accessor and a newer DSH argument reader', () => {
  const args = { text: (key) => key === 'prompt' ? 'from argument view' : undefined, value: (key) => key === 'count' ? 3 : undefined };
  const running = renderCard({ phase: 'preparing', block: { args } });
  assert.equal(promptTextOf(running), 'from argument view');
  const block = { isError: true, args, get call() { throw Error('bad call'); }, content: [{ type: 'text', text: 'HTTP 400' }] };
  const failed = renderCard({ phase: 'result', block, useDisclosure: withDisclosure(true) });
  assert.equal(promptTextOf(failed), 'from argument view');
  assert.match(JSON.stringify(failed), /HTTP 400/);
  assert.match(JSON.stringify(failed), /张数: 3/);
});

await check('error text cannot impersonate a save failure or expose a bearer token', () => {
  const block = { kind: 'tool-result', isError: true, content: [{ type: 'text', text:
    'Error: Image API answered HTTP 400: invalid Bearer test-credential\nImage save failed.' }] };
  const card = renderCard({ block });
  const text = JSON.stringify(card);
  assert.match(text, /生成失败/);
  assert.match(text, /HTTP 400/);
  assert.doesNotMatch(text, /test-credential|图片保存失败|生成中/);
});

await check('a rendering failure resets for the settled result or a different session or call', () => {
  const props = { sessionId: 'A', callId: '1', phase: 'start', block: {} };
  const initial = toolView.getDerivedStateFromProps(props, {});
  const crashed = { ...initial, ...toolView.getDerivedStateFromError(new Error('render')) };
  assert.equal(toolView.getDerivedStateFromProps(props, crashed), null);
  for (const update of [{ phase: 'result' }, { sessionId: 'B' }, { callId: '2' }]) {
    assert.equal(toolView.getDerivedStateFromProps({ ...props, ...update }, crashed).failure, null);
  }
});

// The normal self-check supplies an isolated workspace with a serialized result from process 1.
if (process.argv[2] === '--replay') {
  const { runReplayChecks } = await import('./replay.mjs');
  await runReplayChecks({ check, renderCard, previews, walk, setLocale });
}

await check('no hostile input shape can throw out of the card', () => {

  const cases = [
    ['no props at all', undefined],
    ['null props', null],
    ['props is a string', 'nope'],
    ['props is a number', 42],
    ['null block', { phase: 'result', block: null }],
    ['block is a string', { phase: 'result', block: 'nope' }],
    ['block is a number', { phase: 'result', block: 42 }],
    ['phase is a number', { phase: 7, block: {} }],
    ['phase is null', { phase: null, block: {} }],
    ['phase missing', { block: {} }],
    ['meta is an array', { phase: 'result', block: { meta: [] } }],
    ['meta images is a string', { phase: 'result', block: { meta: { images: 'nope' } } }],
    ['meta images holds junk', { phase: 'result', block: { meta: { images: [null, 7, 'x', {}, { url: 5 }] } } }],
    ['argsRaw is an object', { phase: 'preparing', block: { argsRaw: { prompt: 'x' } } }],
    ['argsRaw is a number', { phase: 'preparing', block: { argsRaw: 5 } }],
    ['argsRaw is a huge non-JSON string', { phase: 'preparing', block: { argsRaw: 'x'.repeat(50000) } }],
    ['call is a string', { phase: 'result', block: { call: 'nope', meta: {} } }],
    ['call.argsRaw is null', { phase: 'result', block: { call: { argsRaw: null }, meta: {} } }],
    ['prompt is a number', { phase: 'result', block: { call: { argsRaw: JSON.stringify({ prompt: 123 }) }, meta: {} } }],
    ['prompt is an object', { phase: 'result', block: { call: { argsRaw: JSON.stringify({ prompt: { a: 1 } }) }, meta: {} } }],
    ['useDisclosure is not a function', { phase: 'result', block: { call: { argsRaw: '{"prompt":"x"}' }, meta: {} }, useDisclosure: 5 }],
    ['arguments hook returns a number', { phase: 'preparing', block: {}, useToolCallArgumentsPartial: () => 5 }],
    ['arguments hook returns null', { phase: 'preparing', block: {}, useToolCallArgumentsPartial: () => null }],
    ['arguments hook throws', { phase: 'preparing', block: {}, useToolCallArgumentsPartial: () => { throw new Error('boom'); } }],
    ['disclosure hook throws', { phase: 'result', block: { call: { argsRaw: '{"prompt":"x"}' }, meta: {} }, useDisclosure: () => { throw new Error('boom'); } }],
    ['disclosure hook is a Proxy that throws', { phase: 'result', block: {}, useDisclosure: () => new Proxy({}, { get() { throw new Error('boom'); } }) }],
    ['arguments hook is a Proxy that throws', { phase: 'preparing', block: {}, useToolCallArgumentsPartial: () => new Proxy({}, { get() { throw new Error('boom'); } }) }],
  ];
  const failures = [];
  for (const [label, props] of cases) {
    try {
      const node = props === undefined ? react.createElement(toolView) : react.createElement(toolView, props);
      if (!node) failures.push(`${label} -> rendered nothing`);
    } catch (error) {
      failures.push(`${label} -> THREW ${String(error.message).slice(0, 60)}`);
    }
  }
  if (failures.length > 0) throw new Error(failures.join(' | '));
});

await check('a malformed result meta renders nothing instead of throwing', () => {
  const broken = renderCard({ phase: 'result', block: { meta: 'not-an-object' } });
  const empty = renderCard({ phase: 'result', block: {} });
  if (JSON.stringify(broken).includes('"img"')) throw new Error('rendered images from junk');
  if (!JSON.stringify(empty).includes('未返回图片')) throw new Error(JSON.stringify(empty).slice(0, 200));
});

await check('a hostile meta is filtered, not escalated to the boundary', () => {

  const hostile = {
    phase: 'result',
    block: {
      call: { argsRaw: JSON.stringify({ prompt: 'x' }) },
      meta: {
        images: [
          null,
          7,
          'nope',
          {},
          { url: 5 },
          { url: '' },
          { get path() { throw new Error('image path blew up'); } },
          { get url() { throw new Error('legacy URL must not be read'); }, path: '/ok.png' },
        ],
      },
    },
  };
  const node = renderCard(hostile);
  const text = JSON.stringify(node);
  if (text.includes('这张卡片渲染失败')) throw new Error('a filterable shape reached the boundary');
  const urls = [];
  walk(node, (entry) => {
    if (entry.type === 'img') urls.push(entry.props.src);
  });
  assert.deepEqual(urls.map((url) => new URL(url).searchParams.get('path')), ['/ok.png']);
});

await check('the boundary still renders a card when the view itself fails', () => {

  const boundary = new toolView({ phase: 'result', block: {} });
  boundary.props = { phase: 'result', block: {} };
  boundary.state = { failure: new Error('render went wrong') };
  const fallback = boundary.render();
  const text = JSON.stringify(fallback);
  if (!text.includes('图片生成')) throw new Error('the fallback has no title');
  if (!text.includes('这张卡片渲染失败')) throw new Error('the fallback did not name the failure');
  if (!text.includes('render went wrong')) throw new Error('the fallback hid the reason');
  if (text.includes('展开提示词')) throw new Error('the fallback tried to render the full card');
});

await check('the boundary passes a healthy card straight through', () => {
  const boundary = new toolView({ phase: 'result', block: { call: { argsRaw: '{"prompt":"hi"}' }, meta: {} } });
  boundary.props = { phase: 'result', block: { call: { argsRaw: '{"prompt":"hi"}' }, meta: {} } };
  const rendered = boundary.render();
  if (!JSON.stringify(rendered).includes('展开提示词')) throw new Error('a healthy card was replaced by the fallback');
});

const sizeErrorOf = (node) => {
  let reason = null;
  walk(node, (entry) => {
    const value = entry.props?.['data-size-error'];
    if (typeof value === 'string') reason = value;
  });
  return reason;
};

const typeIntoResolution = async (value) => {
  await openSettingsTab('默认参数');
  const field = findByType('input', { type: 'text', placeholder: '宽x高，如 1536x864' });
  if (!field) throw new Error('the resolution input is missing');
  field.props.onChange({ target: { value } });
  tree = rerender();
  const input = findByType('input', { type: 'text', placeholder: '宽x高，如 1536x864' });
  const noticed = sizeErrorOf(tree);
  return { reason: noticed, seen: input?.props?.value };
};

await check('the form accepts a legal custom size without complaint', async () => {
  for (const size of ['1536x864', '3840x2160', '2880x2880', '1024x768']) {
    const { reason } = await typeIntoResolution(size);
    if (reason !== null) throw new Error(`${size} was flagged as ${reason}`);
  }
});

await check('the form refuses an empty box as auto rather than an error', async () => {
  const { reason } = await typeIntoResolution('');
  if (reason !== null) throw new Error(`an empty box was flagged as ${reason}`);
});

await check('the form reports the same rule the host would', async () => {
  const cases = [
    ['1536x865', 'step'],

    ['2048x600', 'step'],

    ['5008x1008', 'ratio'],

    ['5008x2048', 'cap'],
    ['640x832', 'floor'],
    ['3840x3840', 'ceiling'],
  ];
  for (const [size, rule] of cases) {
    const { reason, seen } = await typeIntoResolution(size);
    if (reason !== rule) throw new Error(`${size} reported ${reason}, expected ${rule} (the box held ${JSON.stringify(seen)})`);
  }
});

await check('the form agrees with the host verdict table', async () => {

  const table = [
    ['1536x864', null],
    ['1024x768', null],
    ['3840x2160', null],
    ['2880x2880', null],
    ['2048x2048', null],
    ['1536x865', 'step'],
    ['2048x600', 'step'],
    ['1000x1000', 'step'],
    ['5008x1008', 'ratio'],
    ['5008x2048', 'cap'],
    ['640x832', 'floor'],
    ['3840x3840', 'ceiling'],
    ['4096x4096', 'cap'],
    ['64x64', 'floor'],
    ['nonsense', 'format'],
    ['1536', 'format'],
  ];
  for (const [size, expected] of table) {
    const { reason } = await typeIntoResolution(size);
    if (reason !== expected) throw new Error(`${size}: form says ${reason}, table says ${expected}`);
  }
});

await check('the form never calls an illegal size legal', async () => {
  for (const size of ['3840x3840', '1536x865', '5008x1008', '3856x1024', '640x832', 'nonsense']) {
    const { reason } = await typeIntoResolution(size);
    if (reason === null) throw new Error(`${size} passed the form check`);
  }
});

await check('invalid defaults cannot be saved, but a small valid GIF is accepted', async () => {
  await openSettingsTab('默认参数');
  const select = (choice, value) => {
    const field = findAllByType('select').find((node) => optionValues(node).includes(choice));
    field.props.onChange({ target: { value } });
    tree = rerender();
  };
  const size = (value) => {
    findByType('input', { placeholder: '宽x高，如 1536x864' }).props.onChange({ target: { value } });
    tree = rerender();
  };
  const blocked = (reason) => {
    const save = findByText('保存');
    assert.equal(save.props.disabled, true, `Save should be blocked: ${reason}`);
    assert.ok(JSON.stringify(tree).includes(reason));
    // This guard runs before the first await. Keep edits together before the fixture's next describe().
    save.props.onClick();
    assert.equal(mutations.length, 0);
  };
  mutations.length = 0;
  size('512x512');
  blocked('655360');
  select('gif', 'gif');
  assert.equal(sizeErrorOf(tree), null);
  assert.equal(findByText('保存').props.disabled, false);
  size('00x00');
  blocked('宽x高');
  size('1024x1024');
  select('gif', 'svg');
  blocked('SVG');
  select('10', '1');
  select('transparent', 'transparent');
  blocked('透明背景');
  select('gif', 'webp');
  assert.equal(findByText('保存').props.disabled, false);
  await findByText('保存').props.onClick();
  assert.equal(mutations.length, 1);
});

await check('settings validate legacy mixed-case formats, unknown choices and invalid timeouts', async () => {
  const row = describeValue.namespaces[0];
  const original = row.value;
  try {
    for (const [values, expected] of [
      [{ outputFormat: ' SVG ' }, 'SVG 只能'],
      [{ outputFormat: 'JPEG', background: 'Transparent' }, '透明背景只支持'],
      [{ outputFormat: 'bad-format' }, '选择支持的值'],
      [{ requestTimeoutSec: 0 }, '超时须'],
      [{ requestTimeoutSec: 29 }, '超时须'],
      [{ safetyIdentifier: '字'.repeat(129) }, '安全标识不能超过'],
      [{ outputFormat: 'GIF', defaultResolution: '512X512' }, null],
    ]) {
      row.value = { ...original, ...values };
      await openSettingsTab('默认参数');
      assert.equal(findByText('保存').props.disabled, Boolean(expected));
      if (expected) assert.ok(JSON.stringify(tree).includes(expected), expected);
    }
  } finally { row.value = original; }
});

const failures = results.filter((line) => line.startsWith('FAIL'));
console.log(['client contract', ...results].join('\n'));
console.log(failures.length === 0 ? '\nALL PASS' : `\n${failures.length} FAILED`);
process.exitCode = failures.length === 0 ? 0 : 1;
