'use strict';
/**
 * Reads hotelos-web/src/lib/types.ts (the shared contract) and checks real responses against it,
 * so the API and the apps cannot drift apart. Understands the small part of TypeScript that file uses.
 */
const fs = require('node:fs');
const path = require('node:path');

const FILE = path.join(__dirname, '../../hotelos-web/src/lib/types.ts');

function tokenize(source) {
  return source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').match(/'[^']*'|[A-Za-z_][\w]*|[{}[\]()<>|&;:,?=]/g);
}
function parse(source) {
  const t = tokenize(source); let i = 0;
  const peek = () => t[i]; const next = () => t[i++];
  const expect = (x) => { const got = next(); if (got !== x) throw new Error(`types.ts: expected ${x}, got ${got} near ${t.slice(i - 6, i + 4).join(' ')}`); };
  const types = {};
  function object() {
    expect('{'); const fields = {};
    while (peek() !== '}') {
      const name = next(); const optional = peek() === '?' && !!next();
      expect(':'); fields[name] = { type: union(), optional };
      if (peek() === ';' || peek() === ',') next();
    }
    expect('}'); return { kind: 'object', fields };
  }
  function atom() {
    const x = peek(); let node;
    if (x === '{') node = object();
    else if (x === '(') { next(); node = union(); expect(')'); } else if (x.startsWith("'")) { next(); node = { kind: 'literal', value: x.slice(1, -1) }; } else {
      next();
      if (x === 'Record') { expect('<'); union(); expect(','); const value = union(); expect('>'); node = { kind: 'record', value }; } else if (['string', 'number', 'boolean', 'null'].includes(x)) node = { kind: x };
      else node = { kind: 'ref', name: x };
    }
    while (peek() === '[') { next(); if (peek() === ']') { next(); node = { kind: 'array', of: node }; } else { const key = next().slice(1, -1); expect(']'); node = { kind: 'index', of: node, key }; } }
    return node;
  }
  function union() {
    if (peek() === '|') next();
    const parts = [atom()];
    while (peek() === '|') { next(); parts.push(atom()); }
    return parts.length === 1 ? parts[0] : { kind: 'union', parts };
  }
  while (i < t.length) {
    expect('export'); const word = next(); const name = next();
    if (word === 'type') { expect('='); types[name] = union(); if (peek() === ';') next(); } else {
      let base = null; if (peek() === 'extends') { next(); base = next(); }
      const body = object();
      types[name] = base ? { kind: 'extends', base, body } : body;
    }
  }
  return types;
}

const types = parse(fs.readFileSync(FILE, 'utf8'));
const resolve = (node) => {
  if (node.kind === 'ref') { if (!types[node.name]) throw new Error(`Unknown type ${node.name}`); return resolve(types[node.name]); }
  if (node.kind === 'extends') return { kind: 'object', fields: { ...resolve(types[node.base]).fields, ...node.body.fields } };
  if (node.kind === 'index') return resolve(resolve(node.of).fields[node.key].type);
  return node;
};
function problems(value, node, at) {
  const n = resolve(node);
  const wrong = (want) => [`${at}: expected ${want}, got ${JSON.stringify(value)?.slice(0, 80)}`];
  switch (n.kind) {
    case 'string': case 'number': case 'boolean': return typeof value === n.kind && (n.kind !== 'number' || Number.isFinite(value)) ? [] : wrong(n.kind);
    case 'null': return value === null ? [] : wrong('null');
    case 'literal': return value === n.value ? [] : wrong(`'${n.value}'`);
    case 'array': return Array.isArray(value) ? value.flatMap((v, i) => problems(v, n.of, `${at}[${i}]`)) : wrong('an array');
    case 'record': return value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).flatMap(([k, v]) => problems(v, n.value, `${at}.${k}`)) : wrong('an object');
    case 'union': { const tries = n.parts.map((p) => problems(value, p, at)); return tries.some((x) => !x.length) ? [] : tries.sort((a, b) => a.length - b.length).find((x) => !x[0].startsWith(`${at}: expected`)) ?? tries[0]; }
    case 'object': {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return wrong('an object');
      const out = [];
      for (const [k, f] of Object.entries(n.fields)) { if (value[k] === undefined) { if (!f.optional) out.push(`${at}.${k}: missing`); } else out.push(...problems(value[k], f.type, `${at}.${k}`)); }
      for (const k of Object.keys(value)) if (!n.fields[k]) out.push(`${at}.${k}: not in types.ts`);
      return out;
    }
    default: throw new Error(`Cannot check ${n.kind}`);
  }
}
/** check(value, 'Room[]') or check(value, 'Room & {tasks: Task[]}') throws a readable list of differences. */
function check(value, type) {
  const parts = type.split(/ & /).map((p) => parse(`export type X = ${p};`).X);
  const node = parts.length === 1 ? parts[0] : { kind: 'object', fields: Object.assign({}, ...parts.map((p) => resolve(p).fields)) };
  const list = problems(value, node, type.split(' ')[0]);
  if (list.length) throw new Error(`Response does not match ${type}:\n  ${list.slice(0, 12).join('\n  ')}`);
  return value;
}
module.exports = { check, types };
