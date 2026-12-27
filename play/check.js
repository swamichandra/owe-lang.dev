// Copyright 2026 Swami Chandrasekaran
// SPDX-License-Identifier: Apache-2.0
// Author: Swami Chandrasekaran
//
// Runs the playground's program under Node and checks that it gives what the page relies on.
// node site/play/check.js [owe.wasm]   The tests run it against a fresh build, with OWE_WASM_EXEC set to Go's own loader.
const fs = require('fs'), path = require('path');
require(process.env.OWE_WASM_EXEC || './wasm_exec.js');
const wasm = process.argv[2] || path.join(__dirname, 'owe.wasm');
const root = path.join(__dirname, '..', '..');
const fail = m => { console.error('FAIL', m); process.exit(1); };
const go = new Go();
WebAssembly.instantiate(fs.readFileSync(wasm), go.importObject).then(async r => {
  go.run(r.instance);
  await new Promise(s => setTimeout(s, 50));
  const read = f => fs.readFileSync(path.join(root, f), 'utf8'), J = JSON.parse;
  const hello = read('examples/hello.owe');
  let c = J(owe.check(hello));
  if (!c.ok || c.picture.cases[0].name !== 'refund' || !c.who.startsWith('Shop.settle, in refund\n')) fail('hello.owe: ' + JSON.stringify(c));
  c = J(owe.check(hello.replace('amount: pay', 'amount: offer')));
  if (c.ok || c.line !== 20 || !c.message.includes('Someone has to decide first')) fail('a wrong program: ' + JSON.stringify(c));
  if (!c.picture || !c.picture.cases[0].steps[3].wires.some(w => w.from === 'offer' && w.trust === 'claim')) fail('a rejected program still has a picture: ' + JSON.stringify(c.picture));
  if (J(owe.check('owe')).picture !== null) fail('text that can\'t be read has no picture');
  const loose = hello.replace('paid  =', 'paid =');
  if (J(owe.check(loose)).tidy || !J(owe.check(hello)).tidy || owe.tidy(loose) !== hello) fail('tidy: ' + owe.tidy(loose));
  // the debugger: the answers so far go in, and what happened comes out
  const debug = (src, d) => J(owe.debug(src, JSON.stringify(d)));
  let d = debug(hello, { name: 'refund', values: ['A7'], answers: { paid: ['80'], offer: ['12'], done: ['true'] } });
  if (d.state !== 'done' || !d.trace.some(e => e.kind === 'did' && e.call === 'Shop.settle(A7, 12)')) fail('inside the limit: ' + JSON.stringify(d));
  d = debug(hello, { name: 'refund', values: ['A7'], answers: { paid: ['80'], offer: ['60'] } });
  if (!d.ask || d.ask.id !== 'pay' || d.ask.options.join() !== '60,0' || d.ask.answers[0].tests.every(x => x.holds)) fail('outside the limit: ' + JSON.stringify(d));
  d = debug(read('examples/refund.owe'), { name: 'refund', values: ['T1'], late: 'order paid', answers: {} });
  if (d.state !== 'escalated' || !/Director takes over/.test(d.why)) fail('a deadline that has passed: ' + JSON.stringify(d));
  if (!debug(hello, { name: 'Nope' }).error || !debug('owe', { name: 'x' }).error) fail('a case that can\'t start');
  // the builder: a change goes in, and the new text comes out
  const pay = J(owe.check(hello)).picture.cases[0].steps[2];
  pay.answers[0].in = '0..50';
  let out = J(owe.edit(hello, JSON.stringify({ do: 'set', line: pay.line, step: pay })));
  if (out.src !== hello.replace('0..20', '0..50')) fail('a limit that was changed: ' + JSON.stringify(out));
  pay.answers[0].in = '0..';
  out = J(owe.edit(hello, JSON.stringify({ do: 'set', line: pay.line, step: pay })));
  if (!out.error || out.src) fail('half a range: ' + JSON.stringify(out));
  out = J(owe.fresh(JSON.stringify({ agent: 'Bot', gives: 'amount', case: 'refund', to: 'Customer', thing: 'order', system: 'Shop', owner: 'Lead', upto: '20', total: '200', taker: 'Ops', due: '2d' })));
  if (out.error || !J(owe.check(out.src)).ok) fail('a new program: ' + JSON.stringify(out));
  for (const e of eval(fs.readFileSync(path.join(__dirname, 'examples.js'), 'utf8').replace('window.OWE_EXAMPLES =', '(') .replace(/;\s*$/, ')'))) {
    const at = ['', 'examples', 'examples/domains'].map(d => path.join(root, d, e.file)).find(f => fs.existsSync(f));
    if (!at) fail(e.file + ' is in the menu and not in the examples');
    const now = fs.readFileSync(at, 'utf8');
    if (now !== e.src) fail('site/play/examples.js is behind ' + e.file + '. Run site/play/build.sh');
    const x = JSON.parse(owe.check(e.src));
    if (!x.ok) fail(e.file + ' is not accepted');
    for (const n in e.values) if (!x.picture.cases.some(q => q.name === n && q.params.length === e.values[n].length)) fail(e.file + ': the values for ' + n + ' do not fit');
  }
  console.log('ok');
  process.exit(0);
});
