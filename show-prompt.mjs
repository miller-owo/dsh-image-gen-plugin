import './checks/dsh.mjs';

const host = await import('./index.js');

let registered;
host.apply(
  {
    effect: (fn) => fn(),
    tools: { register: (definition) => ((registered = definition), () => {}) },
  },
  host.Config({}),
);

const width = process.stdout.columns ?? 100;
const rule = (char) => char.repeat(Math.min(width, 100));
const wrap = (text) => {
  const limit = Math.min(width, 100);
  const lines = [];
  let line = '';
  for (const word of String(text).split(' ')) {
    if ((line + word).length + 1 > limit) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines.join('\n');
};

console.log(rule('='));
console.log('TOOL NAME');
console.log(rule('='));
console.log(registered.name);
console.log();
console.log(rule('='));
console.log('TOOL DESCRIPTION (as one paragraph, exactly what the model reads)');
console.log(rule('='));
console.log(wrap(registered.description));
console.log();
console.log(rule('='));
console.log('PARAMETERS');
console.log(rule('='));
for (const [key, field] of Object.entries(registered.parameters.properties)) {
  const required = registered.parameters.required?.includes(key) ? ' [required]' : ' [optional]';
  const kind = field.enum ? `enum(${field.enum.join('|')})` : field.type;
  console.log(`\n${key}${required}  ${kind}`);
  console.log(wrap(field.description));
}
console.log();
console.log(rule('='));
console.log('WHAT A CALL RETURNS (render projection)');
console.log(rule('='));
console.log(wrap(registered.output.render({ prompt: 'x' }, {
  images: [
    { index: 1, path: 'D:\\out\\a.png', bytes: 1536000, mime: 'image/png' },
    { index: 2, path: 'D:\\out\\b.png', bytes: 1540000, mime: 'image/png' },
  ],
  savedTo: 'D:\\out',
  model: 'gpt-image-2.6-flare',
  size: '1536x864',
  quality: 'high',
  background: 'auto',
  format: 'png',
  requested: 2,
  returned: 2,
  usageTokens: 4100,
})[0].text));
