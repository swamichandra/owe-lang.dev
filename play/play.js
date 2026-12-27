// Copyright 2026 Swami Chandrasekaran
// SPDX-License-Identifier: Apache-2.0
// Author: Swami Chandrasekaran
//
// The playground: the board, the steps, the debugger and the text of a program. The checker itself is owe.wasm.
'use strict';

const $ = id => document.getElementById(id);
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter(k => k != null)); return e; };
const btn = (text, cls, f) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = f; return b; };
const examples = window.OWE_EXAMPLES || [];
const state = {
  src: examples[0] ? examples[0].src : '', file: examples[0] ? examples[0].file : 'program.owe', editing: false,
  mode: 'policy', view: '', text: false,      // the commitment that is shown
  sel: null,                    // the line of the step that is open, or 'case'
  draft: null,                  // what is being changed in a form: { change, title }
  party: '', undo: [], redo: [],
  turn: {},                     // which item of an each is shown
  plus: null,                   // the line of the step after which one is being added
};
let ready = false, result = null, picture = null, timer = 0;
const MARK = { read: '=', calc: '=', each: '=', claim: '?', decision: '!', effect: '>' };
const MCLASS = { '=': 'm-read', '?': 'm-claim', '!': 'm-decision', '>': 'm-effect' };
const mark = m => el('span', 'mark ' + MCLASS[m], m);

// ---- the program, shown with its marks ----
function paint(line) {
  const out = document.createDocumentFragment();
  const push = (cls, t) => { if (t) out.append(cls ? el('span', cls, t) : document.createTextNode(t)); };
  let code = line, comment = '';
  for (let i = 0, q = false; i < line.length; i++) {
    if (line[i] === '"') q = !q;
    if (line[i] === '#' && !q) { code = line.slice(0, i); comment = line.slice(i); break; }
  }
  const step = code.match(/^(\s*(?:[a-z_][A-Za-z0-9_]*\s*)?)([=?!>])(\s.*)$/);
  if (step) {
    push('', step[1]);
    push('mk ' + { '=': 'm-read', '?': 'm-claim', '!': 'm-decision', '>': 'm-effect' }[step[2]], step[2]);
    words(step[3], push);
  } else {
    const k = code.match(/^(\s*)(to|input|owner|due|done|escalate|may)(?=:)/) || code.match(/^(\s*)(party|authority|agent|system|owe|each|max|if|and|otherwise)\b/);
    if (k) { push('', k[1]); push('k', k[2]); }
    words(k ? code.slice(k[0].length) : code, push);
  }
  push('c', comment);
  return out;
}
function words(t, push) { // the words of the language, who takes part, text in quotes, and everything else
  let was = 0;
  t.replace(/"[^"]*"|[A-Za-z_][A-Za-z0-9_]*/g, (w, i) => {
    push('', t.slice(was, i)); was = i + w.length;
    const tool = t[i - 1] === '.' && t[i - 2] !== '.', label = t[was] === ':';
    push(w[0] === '"' ? 's' : tool || label ? '' : /^[A-Z]/.test(w) ? 'w' : /^(allows|decides|as|is|not|in|sum|of|list|text|number|times|total|day|true|false)$/.test(w) ? 'k' : '', w);
  });
  push('', t.slice(was));
}

function allSteps(c) { const out = []; const walk = S => S.forEach(s => { out.push(s); walk(s.body); }); walk(c.steps); return out; }
function stepAt(n) { // the innermost step that a line of the text belongs to
  let hit = null;
  if (picture) picture.cases.forEach(c => allSteps(c).forEach(s => { if (n >= s.line && n < s.end) hit = { c, s }; }));
  return hit;
}
function shownCase() { return picture && (picture.cases.find(c => c.name === state.view) || picture.cases[0]); }
function show() {
  const view = $('view'), top = view.scrollTop, left = view.scrollLeft;
  view.textContent = '';
  const bad = result && !result.ok ? result.line : 0;
  let on = null;
  if (state.mode === 'debug' && dbg.out && dbg.out.ask && state.sel == null) on = stepAt(dbg.out.ask.line) || { s: { line: dbg.out.ask.line, end: dbg.out.ask.line + 1 } };
  else if (typeof state.sel === 'number') on = stepAt(state.sel);
  if (on) on = on.s;
  state.src.replace(/\n$/, '').split('\n').forEach((line, i) => {
    const n = i + 1, l = el('span', 'l' + (n === bad ? ' bad' : '') + (on && n >= on.line && n < on.end ? ' on' : '') + (stepAt(n) ? ' step' : ''));
    l.dataset.n = n;
    l.append(paint(line), '\n');
    view.append(l);
  });
  view.scrollTop = top; view.scrollLeft = left;
  const lit = view.querySelector('.l.on, .l.bad');
  if (lit) { const y = lit.offsetTop - view.offsetTop; if (y < view.scrollTop || y > view.scrollTop + view.clientHeight - 60) view.scrollTop = Math.max(0, y - 80); }
  $('filename').textContent = state.file;
  $('src').hidden = !state.editing;
  view.hidden = state.editing;
  $('edit').textContent = state.editing ? 'Done' : 'Edit text';
  $('edit').setAttribute('aria-pressed', state.editing);
  $('tidy').hidden = !result || !result.picture || result.tidy !== false;
  $('undo').disabled = $('undo1').disabled = !state.undo.length; $('redo').disabled = !state.redo.length;
  const same = examples.find(e => e.file === state.file && e.src === state.src);
  $('picks').value = same ? same.file : '';
}

// ---- the checker ----
function check() {
  if (!ready) return;
  result = JSON.parse(owe.check(state.src));
  if (result.picture) picture = result.picture;
  const v = $('verdict');
  v.textContent = '';
  if (result.ok) {
    v.className = 'verdict ok';
    v.append(el('b', '', 'Accepted.'), ' The checker found nothing wrong with ' + picture.cases.map(c => c.name).join(', ') + '.');
    result.notes.forEach(n => v.append(el('p', 'note1', el('b', '', 'Note, line ' + n.line + '. '), n.text)));
    if (!result.tidy) v.append(' Its spacing isn\'t the standard one. Tidy sets it.');
  } else {
    v.className = 'verdict no';
    v.append(el('b', '', result.line ? 'Line ' + result.line + '.' : 'Not accepted.'), ' ' + result.message);
  }
  if (picture && !picture.cases.some(c => c.name === state.view)) state.view = picture.cases[0] ? picture.cases[0].name : '';
  who();
  if (state.mode === 'debug') run(); else draw();
  save();
}
function who() {
  const box = $('who');
  box.textContent = '';
  if (!result.ok) return box.append(el('p', 'sub', 'The program has to be accepted first.'));
  if (!result.who.trim()) return box.append(el('p', 'sub', 'This program performs no effect.'));
  let list = null;
  result.who.split('\n').filter(Boolean).forEach(line => {
    if (!line.startsWith(' ')) {
      const act = el('div', 'act'), at = line.indexOf(', in ');
      if (at < 0) { act.append(el('div', 'when', line)); box.append(act); list = null; return; }
      const name = el('div', 'name');
      name.append(el('span', 'mark m-effect', '>'), ' ' + line.slice(0, at) + ' ');
      name.append(el('span', 'when', line.slice(at + 2)));
      list = el('ul');
      act.append(name, list);
      box.append(act);
    } else if (list) {
      const t = line.trim();
      list.append(el('li', line.startsWith('      ') ? 'in' : t.startsWith('influenced by') ? 'agents' : 'people', t));
    }
  });
  box.append(el('p', 'sub', 'A program names authorities. The person who holds each one is set where the program runs, so that has to be checked there.'));
}



// ---- changes to the text, with undo ----
function put(src, keep) {
  if (src === state.src) return;
  state.undo.push([state.src, state.file]); if (state.undo.length > 200) state.undo.shift();
  state.redo = [];
  state.src = src; $('src').value = src;
  if (!keep) { state.draft = null; state.party = ''; }
}
function step(from, to) {
  if (!from.length) return;
  to.push([state.src, state.file]);
  const was = state.file;
  [state.src, state.file] = from.pop(); $('src').value = state.src;
  if (was !== state.file) { state.view = ''; dbg.values = {}; dbg.before = {}; dbg.name = ''; reset(); }
  state.draft = null; state.sel = null; state.party = '';
  check();
}

// ---- the view: the board, the steps or the debugger ----
function draw() {
  const box = $('pic');
  box.textContent = '';
  document.body.classList.toggle('simple', state.mode === 'policy'); document.body.classList.toggle('text', state.text);
  $('m-policy').setAttribute('aria-pressed', state.mode === 'policy');
  $('m-build').setAttribute('aria-pressed', state.mode === 'build');
  $('m-debug').setAttribute('aria-pressed', state.mode === 'debug');
  $('hint').textContent = state.mode === 'policy' ? 'Change anything in the case and watch who decides. Drag a black limit to change the policy itself.' : state.mode === 'build' ? 'Tap a step to change it, or + to add one. Every change is written into the program.' : 'You answer each question. Tap a step to see why it went that way, or to change an answer.';
  const cs = $('cases');
  cs.textContent = '';
  cs.hidden = !picture || picture.cases.length < 2;
  const c = shownCase();
  if (!c) { box.append(el('p', 'sub', result ? 'There is nothing to draw until the program can be read.' : '')); show(); return; }
  if (!cs.hidden) picture.cases.forEach(x => {
    const b = btn(x.name, '', () => { state.view = x.name; state.sel = null; state.draft = null; dbg.look = true; draw(); });
    b.setAttribute('aria-pressed', x === c); cs.append(b);
  });
  if (result && !result.picture) box.append(el('p', 'verdict wait', 'This is the last version of the program that could be read. The text has a mistake on line ' + result.line + '.'));
  lists(c);
  if (state.mode === 'policy') { box.append(board(c)); show(); return; }
  box.append(deal(c));
  if (state.mode === 'debug') box.append(setup(c));
  if (state.mode === 'debug' && !(result && result.ok)) { box.append(el('p', 'verdict no', 'A case can run once the checker accepts the program.')); show(); return; }
  const main = flow(c, c.steps, '');
  box.append(main);
  box.append(el('div', 'keys', 'What is handed on: ', el('span', 'tok fact', 'a fact'), el('span', 'tok claim', 'only what an agent says'), el('span', 'tok decided', 'decided')));
  if (state.mode === 'debug') box.append(...ending()); else box.append(parties(c));
  show();
}
function deal(c) {
  const d = el('div', 'deal');
  const due = c.due.replace(/^(\d+)([dhm])$/, (_, n, u) => n + ' ' + { d: 'day', h: 'hour', m: 'minute' }[u] + (n === '1' ? '' : 's'));
  const m = /^(\w+)\.(\w+)\(/.exec(c.done), fact = (label, value) => el('span', 'f', el('small', '', label), el('b', '', value));
  d.append(el('div', 'what', el('small', '', 'What is owed'), el('strong', '', plain(c.name, true))));
  d.append(el('div', 'facts', fact('Owed to', plain(c.to)), fact('One case per', c.params.map(p => plain(p.name)).join(', ')), fact('Owner', plain(c.owner)), fact('Due within', due),
    fact('Done when', m ? plain(m[1]) + ' confirms: ' + plain(m[2]) : plain(c.done)), fact('If late', plain(c.escalate) + ' takes over')));
  if (state.mode === 'build') {
    if (state.sel === 'case') return el('div', '', d, panel(c));
    d.append(btn('Change this', '', () => { state.sel = 'case'; state.party = ''; state.plus = null; state.draft = { change: { do: 'case', line: c.line, case: copy({ ...c, steps: [] }) } }; draw(); }));
  }
  return d;
}
const copy = x => JSON.parse(JSON.stringify(x));
function lists(c) {
  const names = new Set(c.params.map(p => p.name));
  allSteps(c).forEach(s => { if (s.name) names.add(s.name); });
  (state.src.match(/\b[a-z_]\w*(?:\.\w+)+(?!\()/g) || []).forEach(p => { if (names.has(p.split('.')[0])) names.add(p); });
  const fill = (id, L) => { $(id).textContent = ''; [...L].forEach(v => $(id).append(new Option(v, v))); };
  fill('d-values', names);
  ['party', 'authority', 'agent', 'system'].forEach(k => fill('d-' + k, picture.parties.filter(p => p.kind === k || k === 'party' && p.kind === 'authority').map(p => p.name)));
}

// One commitment's steps, from top to bottom. Each row shows who acts and, beside them, what they do.
function flow(c, S, pre) {
  const f = el('div', 'flow');
  const at = seenAt(c);
  const plus = (into, s) => { // a place to add a step after this one
    if (state.mode !== 'build') return;
    const on = state.plus === s.line, b = btn('+', 'plus', () => { state.plus = on ? null : s.line; state.sel = null; state.draft = null; draw(); });
    b.setAttribute('aria-label', 'Add a step here'); b.setAttribute('aria-expanded', on);
    into.append(el('div', 'gap', b));
    if (on) into.append(adders(c, 'Add', s.line, ''));
  };
  const place = (S, into, pre) => {
    S.forEach(s => {
      const row = el('div', 'r');
      let mine = into;
      const seen = state.mode === 'debug' ? at(pre + s.key) : null;
      row.append(actor(s), card(c, s, seen, pre));
      if (s.kind === 'each') { mine = el('div', 'loop'); into.append(mine); }
      mine.append(row);
      if (isShown(s, pre)) mine.append(panel(c, s, seen, pre));
      else if (state.mode === 'build' && result && !result.ok && result.line >= s.line && result.line < s.end && !(s.body.length && result.line > s.line)) mine.append(el('div', 'panel no', result.message + '.'));
      if (state.draft && state.draft.after === s.line) mine.append(panel(c));
      if (s.kind === 'each') {
        let next = pre + s.name + '[?].';
        if (state.mode === 'debug') {
          const n = turns(c, pre + s.name), k = Math.min(state.turn[pre + s.name] ?? Infinity, n - 1);
          if (n > 0) {
            next = pre + s.name + '[' + k + '].';
            const t = el('div', 'turns', 'Item ');
            for (let i = 0; i < n; i++) { const b = btn(String(i + 1), '', () => { state.turn[pre + s.name] = i; state.sel = null; dbg.look = true; draw(); }); b.setAttribute('aria-pressed', i === k); t.append(b); }
            mine.append(t);
          }
        }
        place(s.body, mine, next);
      }
      plus(into, s);
    });
  };
  const still = (who, kind, cls, tag, title, value) => { // a row that is not a step of the program
    const row = el('div', 'r'), node = el('div', 'node ' + cls, el('span', 'tag', tag), el('span', 't', title));
    if (value != null) node.append(el('span', 'foot', el('span', 'v', value)));
    row.append(el('span', 'av ' + kind, icon(who)), node);
    return { row, node };
  };
  c.params.forEach(p => { if (p.claimed && !pre) { // a value the opener claims is drawn as a claim
    f.append(still('agent', 'claim', 'claim', 'Whoever opens the case says', plain(p.name, true), state.mode === 'debug' && dbg.out && !dbg.out.error ? givenFor(c, p.name) : null).row);
  } });
  place(S, f, pre);
  if (state.mode === 'debug' && !pre) { // the test of the whole commitment is a read too
    const e = at('done'), a = dbg.out && dbg.out.ask, m = /^(\w+)\.(\w+)\(/.exec(c.done);
    const asking = a && a.step === 'done' && a.case === c.name;
    const row = el('div', 'r');
    const node = btn('', 'node' + (asking ? ' on' : e ? '' : ' faint'), () => { state.sel = state.sel === 'done' ? null : 'done'; draw(); });
    node.append(el('span', 'tag', 'Is the work done?'), el('span', 't', m ? plain(m[1]) + ' confirms: ' + plain(m[2]) : plain(c.done)));
    if (e) node.append(el('span', 'foot', el('span', 'v', 'true')));
    row.append(el('span', 'av read', icon('system'), m ? plain(m[1]) : ''), node); f.append(row);
    if (asking && state.sel == null) f.append(question(a));
    else if (state.sel === 'done' && e) f.append(past(c, null, e));
  }
  return f;
}
// ---- the picture of a step ----
// A name as a person would write it: amount_paid is amount paid, CareLead is Care Lead.
function plain(name, capital) {
  const t = String(name).replace(/[_.]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^"(.*)"$/, '$1');
  return capital ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}
const ICON = {
  system: '<rect x="4" y="4.500" width="16" height="6.500" rx="2"/><rect x="4" y="13" width="16" height="6.500" rx="2"/><path d="M7.500 7.750h.01M7.500 16.250h.01"/>',
  agent: '<rect x="5" y="8.500" width="14" height="11" rx="3"/><path d="M12 8.500V5M12 4.500h.01M9.500 13.500h.01M14.500 13.500h.01M10 16.500h4"/>',
  authority: '<circle cx="12" cy="8" r="3.600"/><path d="M4.500 20c.8-4 3.800-6 7.500-6s6.700 2 7.500 6"/>',
  calc: '<path d="M7 9.500h10M7 14.500h10"/>',
  each: '<path d="M18.500 10A6.700 6.700 0 1 0 19 14"/><path d="M19 5v5h-5"/>',
};
function icon(k) {
  const i = el('i');
  i.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICON[k] + '</svg>';
  return i;
}
// Who acts at a step, as a round picture with the name under it.
function actor(s) {
  const kind = { read: 'system', effect: 'system', claim: 'agent', decision: 'authority', calc: 'calc', each: 'each' }[s.kind];
  const name = s.kind === 'decision' ? [...new Set(s.answers.map(a => a.who))].join(', ') : s.party || '';
  return el('span', 'av ' + (s.trust === 'claim' && s.kind !== 'effect' ? 'claim' : s.kind), icon(kind), plain(name));
}
// A value as a token, in the color of how far it can be trusted: a fact, only what an agent says, or decided.
function token(text, T) {
  const t = String(text).trim();
  if (/^[A-Za-z_][\w.]*$/.test(t) && !/^\d/.test(t) && t !== 'text' && t !== 'true' && t !== 'false') return el('span', 'tok ' + (T[t] || T[t.split('.')[0]] || 'fact'), plain(t));
  return el('span', 'tok lit', t === 'text' ? 'any text' : plain(t));
}
const SAID = { '<=': 'is at most', '>=': 'is at least', '<': 'is under', '>': 'is over', in: 'is in' };
const tested = (t, T) => [token(t.left, T), ' ' + (SAID[t.op] || t.op) + ' ', token(t.right, T)];
const span = v => { const m = /^(\S+)\.\.(\S+)$/.exec(v); return m && [m[1], m[2]]; };
// A range as a bar: one stretch, or the stretch that is automatic and the stretch that someone decides.
function bar(from, mid, to, left, right) {
  const b = el('span', 'rng' + (right ? '' : ' one'), el('span', 'auto', left));
  if (right) b.append(el('span', 'ask', right));
  return [b, el('span', 'ticks' + (right ? '' : ' one'), el('span', '', plain(from)), right ? el('span', '', plain(mid)) : null, el('span', '', plain(to)))];
}
function card(c, s, seen, pre) {
  const T = {}, n = btn('', 'node ' + s.kind + (s.trust === 'claim' ? ' t-claim' : ''), () => choose(c, s));
  (s.wires || []).forEach(w => { T[w.from] = w.trust; });
  const add = (cls, ...k) => { const x = el('span', cls); x.append(...k.flat().filter(v => v != null)); n.append(x); return x; };
  const passed = s.args ? s.args.split(',').map(a => a.includes(':') ? a.slice(a.indexOf(':') + 1) : a).filter(a => a.trim()) : [];
  const when = (S, word) => S.forEach((t, i) => add('note', (i ? 'and ' : word + ' '), tested(t, T)));
  let uses = passed.map(a => token(a, T));
  if (s.kind === 'read') { add('tag', 'Fact from ' + plain(s.party)); add('t', plain(s.tool, true)); }
  else if (s.kind === 'claim') {
    add('tag', plain(s.party) + ' says'); add('t', plain(s.tool, true));
    const r = span(s.type);
    if (r) { add('', bar(r[0], '', r[1], 'Taken only in this range')); }
    else if (s.type.includes('\n')) add('opt', el('span', 'k', 'Has to give'), s.type.split('\n').map(x => el('span', 'tok lit', plain(x.split(':')[0].trim()))));
    else if (s.type) add('opt', el('span', 'k', 'Taken only as'), s.type.split(' | ').map(x => token(x, {})).flatMap((x, i) => i ? [' or ', x] : [x]));
  } else if (s.kind === 'calc') { add('tag', 'Worked out'); add('t', plain(s.name, true) + ' = ' + plain(s.value)); uses = []; }
  else if (s.kind === 'each') { add('tag', 'Repeat'); add('t', 'For every ' + plain(s.name) + ' in ' + plain(s.value)); uses = []; }
  else if (s.kind === 'effect') { add('tag', plain(s.party) + ' acts'); add('t', plain(s.tool, true)); when(s.tests, 'only when'); }
  else if (s.kind === 'decision') {
    add('tag', 'Decision'); add('t', plain(s.name, true));
    uses = (s.wires || []).filter(w => !w.test).map(w => token(w.from, T));
    const asked = s.answers.find(a => !a.allow);
    s.answers.forEach(a => {
      if (a.allow) {
        const r = span(a.in), said = allSteps(c).find(x => x.name === a.value && x.kind === 'claim'), top = said && span(said.type);
        if (r) add('', bar(r[0], r[1], top ? top[1] : 'more', (said ? plain(said.party) + ' alone' : 'Nobody is asked'), asked ? plain(asked.who) + ' decides' : 'Not allowed'));
        else add('opt', el('span', 'k', 'Nobody is asked'), 'for ', token(a.value, T), a.in ? [' in ', token(a.in, T)] : null);
        when(a.tests, 'only when');
        if (a.total) add('note', 'until it adds up to ' + a.total + ' in a day');
        if (a.times) add('note', 'at most ' + a.times + ' times a day');
        if (!a.total && !a.times) add('note', 'any number of times a day');
        add('note', 'allowed in advance by ' + plain(a.who));
      } else {
        add('opt', el('span', 'k ask', plain(a.who) + ' chooses'), a.value.split(' | ').map(x => token(x, T)).flatMap((x, i) => i ? [' or ', x] : [x]));
        when(a.tests, 'asked only when');
      }
    });
  }
  const foot = add('foot', uses);
  if (s.name && s.kind !== 'each') foot.append(uses.length ? el('span', 'arrow', '→') : '', el('span', 'tok ' + (s.trust || 'fact'), plain(s.name)));
  if (state.mode === 'build') {
    if (result && !result.ok && result.line >= s.line && result.line < s.end && !(s.body.length && result.line > s.line)) n.classList.add('bad');
  } else {
    const a = dbg.out && dbg.out.ask, asking = a && a.case === c.name && a.step === pre + s.key;
    if (asking) n.classList.add('on');
    else if (s.kind === 'each') { if (!turns(c, pre + s.name)) n.classList.add('faint'); }
    else if (!seen) n.classList.add('faint');
    if (seen) {
      if (seen.kind === 'skip') { n.classList.add('off'); foot.append(el('span', 'v', 'not sent')); }
      else if (seen.kind === 'refused') foot.append(el('span', 'v', 'refused'));
      else foot.append(el('span', 'v', seen.kind === 'did' ? inside(seen.call) : plainly(seen.value)));
    }
  }
  if (!foot.childNodes.length) foot.remove();
  if (state.sel === s.line) n.classList.add('on');
  n.setAttribute('aria-expanded', state.sel === s.line);
  return n;
}
const inside = call => call.slice(call.indexOf('(') + 1, -1);
function plainly(v) { // a record is shown as its fields
  if (/^\{/.test(v)) try { return Object.entries(JSON.parse(v)).map(([k, x]) => k + ' ' + (typeof x === 'string' ? x : Array.isArray(x) ? '(' + plainly(JSON.stringify(x)) + ')' : JSON.stringify(x))).join(', '); } catch {}
  if (/^\[/.test(v)) try { return JSON.parse(v).map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(', '); } catch {}
  return v;
}
function isShown(s, pre) {
  if (state.mode === 'build') return state.sel === s.line && state.draft && !state.draft.after;
  const a = dbg.out && dbg.out.ask;
  return state.sel === s.line || state.sel == null && a && a.case === state.view && a.step === pre + s.key;
}
function choose(c, s) {
  state.party = '';
  state.plus = null;
  if (state.sel === s.line) { state.sel = null; state.draft = null; }
  else { state.sel = s.line; state.draft = state.mode === 'build' ? { change: { do: 'set', line: s.line, step: copy({ ...s, body: [], wires: [] }) } } : null; }
  draw();
}

// ---- the builder ----
const ABOUT = {
  read: s => 'A fact that ' + s.party + ' is asked for.' + (s.trust === 'claim' ? ' It was looked up with something an agent said, so it counts as a claim.' : ''),
  calc: s => 'A calculation. ' + { fact: 'It uses facts only, so it is a fact.', claim: 'Something in it is a claim, so it counts as a claim.', decided: 'It uses what somebody decided.' }[s.trust || 'fact'],
  each: s => 'The steps below it are done for every item of ' + (s.value || 'a list') + '.',
  claim: s => 'This is only what ' + (s.party || 'an agent') + ' says. Somebody has to decide before an effect can rest on it.',
  decision: () => 'The lines are tried in order, and the first one that applies decides.',
  effect: s => 'A change that ' + (s.party || 'a system') + ' is told to make. It happens only after a decision.',
};
const KINDS = { read: 'read', calc: 'calculation', each: 'loop', claim: 'claim', decision: 'decision', effect: 'effect' };
function field(label, obj, key, opt = {}) {
  const i = opt.area ? el('textarea') : el('input');
  if (opt.area) i.rows = Math.max(2, String(obj[key]).split('\n').length); else i.type = 'text';
  i.value = obj[key];
  if (opt.list) i.setAttribute('list', 'd-' + opt.list);
  if (opt.num) i.inputMode = 'decimal';
  i.placeholder = opt.hint || '';
  i.autocapitalize = 'off'; i.autocomplete = 'off'; i.spellcheck = false;
  i.oninput = () => { obj[key] = opt.make ? opt.make(i.value) : i.value; preview(); };
  return el('label', opt.wide ? 'wide' : '', label, i);
}
function choice(label, value, options, f) {
  const s = el('select');
  options.forEach(([v, t]) => s.append(new Option(t, v)));
  s.value = value; s.onchange = () => f(s.value);
  return label ? el('label', '', label, s) : s;
}
const OPS = ['is', 'is not', '<=', '>=', '<', '>', 'in'];
function testRows(T) {
  const box = el('div');
  T.forEach((t, i) => {
    const l = field('', t, 'left', { list: 'values', hint: 'value' }).querySelector('input'), r = field('', t, 'right', { list: 'values', hint: 'compared with' }).querySelector('input');
    l.setAttribute('aria-label', 'The value that is tested'); r.setAttribute('aria-label', 'What it is compared with');
    const op = choice('', t.op, OPS.map(o => [o, o]), v => { t.op = v; preview(); });
    op.setAttribute('aria-label', 'How');
    const x = btn('✕', '', () => { T.splice(i, 1); draw(); });
    x.setAttribute('aria-label', 'Remove this test');
    box.append(el('div', 'test', l, op, r, x));
  });
  box.append(btn(T.length ? 'Add another test' : 'Add a test', 'small', () => { T.push({ left: '', op: 'is', right: '' }); draw(); }));
  return box;
}
function stepForm(s) {
  const f = el('div'), F = el('div', 'fields');
  f.append(F);
  if (s.kind !== 'effect') F.append(field('Name', s, 'name'));
  if (s.kind === 'read' || s.kind === 'effect') F.append(field('System', s, 'party', { list: 'system' }), field('Tool', s, 'tool'));
  if (s.kind === 'claim') F.append(field('Agent', s, 'party', { list: 'agent' }), field('What it is asked to do', s, 'tool'));
  if (/read|claim|effect/.test(s.kind)) F.append(field('What is passed', s, 'args', { list: 'values', hint: 'order, amount: pay' }));
  if (s.kind === 'read' || s.kind === 'claim') F.append(field(s.kind === 'claim' ? 'What an answer may be' : 'Type, if it matters', s, 'type', { wide: true, area: /\n|^\w+\s*:/.test(s.type), hint: '"yes" | "no", or 0..100, or text' }));
  if (s.kind === 'calc') F.append(field('Calculation', s, 'value', { list: 'values', wide: true, hint: 'total - fee' }));
  if (s.kind === 'each') F.append(field('Goes through', s, 'value', { list: 'values' }));
  if (s.kind === 'effect') f.append(el('div', 'lab', 'Only if'), testRows(s.tests));
  if (s.kind === 'decision') {
    s.answers.forEach((a, i) => {
      const b = el('div', 'ans'), G = el('div', 'fields');
      G.append(field('Authority', a, 'who', { list: 'authority' }),
        choice('How', a.allow ? 'allows' : 'decides', [['allows', 'allows, in advance'], ['decides', 'decides, when asked']], v => { a.allow = v === 'allows'; draw(); }),
        field(a.allow ? 'What is allowed' : 'The choices', a, 'value', { list: 'values', hint: a.allow ? 'offer' : 'offer | 0' }), ...(a.allow ? [field('In the range', a, 'in', { hint: '0..50, or empty' })] : []));
      b.append(G, el('div', 'lab', a.allow ? 'Only if' : 'Asked only if'), testRows(a.tests));
      if (a.allow) b.append(el('div', 'fields', field('Max per day, added up', a, 'total', { num: true, hint: 'no limit' }), field('Max times per day', a, 'times', { num: true, hint: 'no limit' })));
      if (s.answers.length > 1) b.append(el('div', 'actions', btn('Remove this line', 'small', () => { s.answers.splice(i, 1); draw(); })));
      f.append(b);
    });
    f.append(btn('Add another line', 'small', () => { s.answers.push({ who: '', allow: false, value: '', in: '', tests: [], total: '', times: '' }); draw(); }));
  }
  return f;
}
function caseForm(c) {
  if (c.about == null) c.about = c.params.map(p => p.name + (p.claimed ? ' ?' : '')).join(', ');
  const F = el('div', 'fields');
  F.append(field('What is owed', c, 'name'), field('To', c, 'to', { list: 'party' }), field('Input', { a: c.about }, 'a', { make: v => { c.about = v; c.params = v.split(',').map(x => ({ name: x.replace('?', '').trim(), claimed: x.includes('?') })); return v; } }),
    field('Owner', c, 'owner', { list: 'authority' }), field('Due', c, 'due', { hint: '2d, 4h or 30m' }), field('Done when', c, 'done', { hint: 'Shop.is_settled(order)' }), field('Escalate to', c, 'escalate', { list: 'authority' }));
  return F;
}
function partyForm(p) {
  const F = el('div', 'fields');
  if (p.kind === 'authority' && p.needs) F.append(el('p', 'sub', 'Whoever decides under this authority has to show ' + p.needs.split('\n').join(', ') + '. Edit the text to change that.'));
  if (p.kind === 'agent') F.append(field('Owner', p, 'owner', { list: 'authority' }));
  return F;
}
let shownPreview = null;
function changed(a, b) { // the lines of b that aren't in a
  const A = a.split('\n'), B = b.split('\n');
  let i = 0, j = 0;
  while (i < B.length && A[i] === B[i]) i++;
  while (j < B.length - i && j < A.length - i && A[A.length - 1 - j] === B[B.length - 1 - j]) j++;
  return B.slice(i, B.length - j).join('\n');
}
function preview() { // what the change would write, and what the checker would say to it
  if (!shownPreview || !state.draft) return;
  const { will, said, apply } = shownPreview, r = JSON.parse(owe.edit(state.src, JSON.stringify(state.draft.change)));
  will.hidden = true;
  if (r.error) { said.className = 'said no'; said.textContent = r.error; apply.disabled = true; return; }
  const lines = changed(state.src, r.src), v = JSON.parse(owe.check(r.src));
  if (r.src === state.src) { said.className = 'said'; said.textContent = 'This is how the program reads now.'; apply.disabled = true; return; }
  apply.disabled = false;
  will.hidden = !lines.trim(); will.textContent = '';
  const L = lines.split('\n'), in_ = Math.min(...L.filter(l => l.trim()).map(l => l.search(/\S/)));
  L.forEach((l, i) => will.append(i ? '\n' : '', paint(l.slice(in_))));
  said.className = 'said ' + (v.ok ? 'ok' : 'no');
  said.textContent = v.ok ? 'The checker accepts the program with this change.' : 'With this change the checker would reject the program: ' + v.message + '. You can still apply it and put that right in the next step.';
}
function commit() {
  const d = state.draft, r = JSON.parse(owe.edit(state.src, JSON.stringify(d.change)));
  if (r.error) return preview();
  const c = shownCase(), was = c ? allSteps(c).map(s => s.line) : [];
  let k = was.indexOf(d.change.line);
  const renamed = d.change.do === 'case' ? d.change.case.name.trim() : '';
  put(r.src);
  if (renamed) state.view = renamed;
  state.sel = null;
  check();
  const now = shownCase();
  if (now && k >= 0 && d.change.do === 'set') { const s = allSteps(now)[k]; if (s) choose(now, s); }
  if (d.change.do === 'add' && now) { // the step that is new
    const L = allSteps(now), i = L.findIndex((s, i) => !was.length || s.key && i > k && d.after && s.kind === d.change.step.kind && (s.name || '') === (d.change.step.name || '').trim() && (s.kind !== 'effect' || s.tool === d.change.step.tool.trim()));
    if (i >= 0) choose(now, L[i]);
  }
}
function panel(c, s, seen, pre) {
  if (state.mode === 'debug') {
    const a = dbg.out && dbg.out.ask;
    if (a && a.case === c.name && s && a.step === pre + s.key && !seen) return question(a);
    return past(c, s, seen);
  }
  const d = state.draft, ch = d.change, p = el('div', 'panel'), close = btn('Close', 'x', () => { state.sel = null; state.draft = null; state.party = ''; draw(); });
  const title = ch.do === 'case' ? 'What is owed' : ch.do === 'party' ? ch.party.name : (ch.do === 'add' ? 'A new ' : 'This ') + KINDS[ch.step.kind];
  p.append(el('div', 'head', el('h3', '', title), close));
  if (ch.step) p.append(el('p', 'sub', ABOUT[ch.step.kind](ch.step)));
  if (ch.do === 'party' && ch.party.may.length) p.append(el('p', 'sub', 'It may use ' + ch.party.may.join(', ') + '. That line is changed in the text.'));
  p.append(ch.do === 'case' ? caseForm(ch.case) : ch.do === 'party' ? partyForm(ch.party) : stepForm(ch.step));
  const will = el('div', 'will'), said = el('div', 'said'), apply = btn(ch.do === 'add' ? 'Add it' : 'Apply', 'go', commit);
  shownPreview = { will, said, apply };
  p.append(will, said);
  const A = el('div', 'actions', apply);
  if (ch.do === 'set') {
    const at = stepIn(c, s.line), move = (what, on) => { const b = btn({ up: 'Up', down: 'Down', remove: 'Remove' }[what], 'small', () => change({ do: what, line: s.line }, what)); b.disabled = !on; return b; };
    A.append(move('up', at.i > 0), move('down', at.i < at.L.length - 1), move('remove', at.L.length > 1));
    p.append(A, adders(c, 'Add a step after it', s.line, ''));
    if (s.kind === 'each') p.append(adders(c, 'Or add one inside it', s.line, 'first'));
  } else p.append(A);
  p.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !apply.disabled) { e.preventDefault(); commit(); } });
  queueMicrotask(preview);
  return p;
}
function stepIn(c, line) {
  let hit = null;
  const walk = L => L.forEach((s, i) => { if (s.line === line) hit = { L, i }; walk(s.body); });
  walk(c.steps);
  return hit;
}
function change(ch, what) {
  const r = JSON.parse(owe.edit(state.src, JSON.stringify(ch)));
  if (r.error) return;
  const c = shownCase(), k = allSteps(c).findIndex(s => s.line === ch.line), me = allSteps(c)[k];
  put(r.src); state.sel = null;
  check();
  if (what !== 'remove') { const s = allSteps(shownCase()).filter(s => s.key === me.key).sort((a, b) => Math.abs(a.line - me.line) - Math.abs(b.line - me.line))[0]; if (s) choose(shownCase(), s); }
}
function adders(c, label, line, where) {
  const A = el('div', 'actions', el('span', 'sub', label));
  [['read', 'Read'], ['calc', 'Calculation'], ['claim', 'Claim'], ['decision', 'Decision'], ['effect', 'Effect']].forEach(([k, t]) => {
    const b = btn('', 'small', () => { state.sel = line; state.draft = { change: { do: 'add', line, where, step: blank(c, k, line) }, after: line, where }; draw(); });
    b.append(MARK[k] + ' ' + t); b.setAttribute('aria-label', t);
    A.append(b);
  });
  return A;
}
function blank(c, kind, line) { // a new step, filled in with what is at hand
  const before = allSteps(c).filter(s => s.line <= line && s.name), first = c.params[0] ? c.params[0].name : '', last = k => before.filter(s => s.kind === k).pop();
  const party = k => (picture.parties.find(p => p.kind === k) || { name: '' }).name, taken = new Set([...c.params.map(p => p.name), ...allSteps(c).map(s => s.name)]);
  const name = n => { let x = n, i = 2; while (taken.has(x)) x = n + i++; return x; };
  const s = { kind, name: '', party: '', tool: '', args: first, type: '', value: '', answers: [], tests: [] };
  const claim = last('claim'), dec = last('decision');
  if (kind === 'read') Object.assign(s, { name: name('facts'), party: party('system'), tool: 'find' });
  if (kind === 'calc') { const n = last('read') || last('decision'); Object.assign(s, { name: name('part'), args: '', value: (n ? n.name : first) + ' * 0.1' }); }
  if (kind === 'claim') Object.assign(s, { name: name('view'), party: party('agent') || 'Bot', tool: 'check', type: '"yes" | "no"', args: [first, ...before.filter(x => x.kind === 'read').map(x => x.name)].join(', ') });
  if (kind === 'decision') Object.assign(s, { name: name('ok'), args: '', answers: [{ who: c.owner, allow: false, in: '', value: claim && !/"/.test(claim.type) && !claim.type.includes('\n') ? claim.name + (/text/.test(claim.type) ? ' | text' : ' | 0') : '"yes" | "no"', tests: [], total: '', times: '' }] });
  if (kind === 'effect') { Object.assign(s, { party: party('system'), tool: 'record', args: first });
    if (dec && /"/.test(dec.answers[0].value)) s.tests = [{ left: dec.name, op: 'is', right: dec.answers[dec.answers.length - 1].value.split(' | ')[0] }]; else if (dec) s.args += ', ' + dec.name; }
  return s;
}
function parties(c) {
  const box = el('div');

  box.append(el('div', 'part', 'Who takes part'));
  const chips = el('div', 'chips');
  picture.parties.forEach(p => {
    const b = btn(p.kind + ' ' + p.name, '', () => {
      if (state.party === p.name) { state.party = ''; state.draft = null; } else { state.party = p.name; state.sel = null; state.draft = { change: { do: 'party', party: copy(p) } }; }
      draw();
    });
    b.setAttribute('aria-pressed', state.party === p.name);
    chips.append(b);
  });
  box.append(chips);
  if (state.party && state.draft && state.draft.change.do === 'party') box.append(panel(c));
  return box;
}

// ---- a new program ----
const START = { agent: 'Helper', gives: 'amount', case: 'refund', to: 'Customer', thing: 'order', system: 'Shop', owner: 'Manager', upto: '20', total: '200', times: '30', taker: 'Director', due: '2d' };
function freshForm() {
  const box = $('fresh'), v = freshForm.v = freshForm.v || { ...START };
  box.textContent = '';
  const said = el('div', 'said no'); said.hidden = true;
  const gap = (k, label, w) => { const i = el('input'); i.type = 'text'; i.value = v[k]; i.setAttribute('aria-label', label); i.style.width = (w || 8) + 2 + 'ch'; i.autocapitalize = 'off'; i.autocomplete = 'off'; i.spellcheck = false; i.oninput = () => { v[k] = i.value; i.style.width = Math.min(24, Math.max(w || 6, i.value.length) + 2) + 'ch'; said.hidden = true; }; return i; };
  const kind = choice('', v.gives, [['amount', 'an amount'], ['yes', 'a yes or no'], ['text', 'a text']], x => { v.gives = x; freshForm(); });
  kind.setAttribute('aria-label', 'What the agent gives');
  const f = el('div', 'blank');
  f.append(el('p', '', gap('to', 'Whom it is owed to'), ' is owed a ', gap('case', 'What is owed'), ' for each ', gap('thing', 'What each case is about'), ', within ', gap('due', 'Deadline', 4), '. ', gap('owner', 'Owner'), ' owns it, and ', gap('taker', 'Who takes over'), ' takes over if it is late.'));
  f.append(el('p', '', 'The agent ', gap('agent', 'Agent'), ' claims ', kind, ', and the system ', gap('system', 'System'), ' carries it out.'));
  if (v.gives === 'amount') f.append(el('p', '', 'The owner allows up to ', gap('upto', 'Amount', 5), ' in advance, max ', gap('total', 'Total per day', 6), ' a day, and decides every other amount.'));
  if (v.gives === 'yes') f.append(el('p', '', 'The owner allows a yes in advance, max ', gap('times', 'Times per day', 4), ' times a day, and decides every other case.'));
  if (v.gives === 'text') f.append(el('p', '', 'The owner uses the text as it is or writes another one.'));
  f.append(said, el('div', 'actions', btn('Create it', 'go', () => {
    const r = JSON.parse(owe.fresh(JSON.stringify({ ...v, times: v.gives === 'yes' ? v.times : '' })));
    if (r.error) { said.textContent = r.error + '.'; said.hidden = false; return; }
    toggleNew(false);
    setSource(r.src, v.case.toLowerCase().replace(/[^a-z0-9]+/g, '_') + '.owe');
  }), btn('Cancel', '', () => toggleNew(false))));
  box.append(f);
}
function toggleNew(on) { $('fresh').hidden = !on; $('new').setAttribute('aria-expanded', on); if (on) freshForm(); }

// ---- the policy board ----
// The first view, for someone who doesn't read programs. It answers three questions: what the agent may do alone, when a
// person is asked, and what happens to a case. The limits are set by dragging, and a case is tried on the same track.
// Nothing here works out a rule by itself: every outcome is what the debugger, which is the runtime, says about the case.
const sim = { file: '', vals: {}, picks: {}, before: {}, late: '', turn: {}, max: {}, fine: {}, more: false, time: false, known: false, out: null, asks: {}, oops: '' };
function simReset() { Object.assign(sim, { vals: {}, picks: {}, before: {}, late: '', turn: {}, max: {}, oops: '' }); }
function anew() { sim.picks = {}; sim.late = ''; } // another case, so whoever answered the last one hasn't answered this one
const bare = id => id.replace(/^(?:\w+\[\d+\]\.)+/, '');         // clause[0].change is change
const pathOf = a => bare(a.step) + (a.part ? '.' + a.part : ''); // the name a program uses for what is asked
const isNum = x => /^-?\d+(\.\d+)?$/.test(String(x).trim());
const nice = v => { if (!(v > 0)) return 1; const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return (m > 5 ? 10 : m > 2 ? 5 : m > 1 ? 2 : 1) * p; };
const tidyNum = (v, step) => { const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)); return String(+(Math.round(v / step) * step).toFixed(d)); };
const allows = c => allSteps(c).flatMap(s => s.answers.filter(a => a.allow).map(a => ({ s, a })));

// Which values a program treats as numbers. A system can give anything, so the program's own use of a value has to tell.
function numbers(c) {
  const N = new Set(), names = t => (t.replace(/"[^"]*"/g, '').match(/[a-z_]\w*(?:\.\w+)*/g) || []);
  allSteps(c).forEach(s => {
    if (s.kind === 'calc') names(s.value).forEach(n => N.add(n));
    (s.type.match(/\S+\.\.\S+/g) || []).forEach(t => names(t).forEach(n => N.add(n)));
    s.answers.forEach(a => { if (a.in) names(a.in + ' ' + a.value).forEach(n => N.add(n)); });
    [...s.tests, ...s.answers.flatMap(a => a.tests)].forEach(t => { if (/[<>]/.test(t.op) || isNum(t.right)) names(t.left + ' ' + t.right).forEach(n => N.add(n)); });
  });
  return N;
}
// A value to begin with. It is chosen so that the first case is one the agent may handle alone.
function sample(c, a) {
  const v = sampled(c, a), r = /^a number from (\S+) to (\S+)$/.exec(a.hint || '');
  return r && isNum(v) ? String(Math.max(+r[1], Math.min(+r[2], +v))) : v;
}
function sampled(c, a) {
  const me = pathOf(a), last = me.split('.').pop(), rng = /^a number from (\S+) to (\S+)$/.exec(a.hint || '');
  const tests = allows(c).flatMap(x => x.a.tests), mine = tests.filter(t => t.left === me);
  if (a.kind === 'done') return 'true';
  if (a.options && a.options.length) { const t = mine.find(t => t.op === 'is'); const w = t && plain(t.right); return a.options.includes(w) ? w : a.options[0]; }
  if (/^numbers/.test(a.hint)) return '200, 100';
  if (/list|pieces/.test(a.hint || '')) { const e = allSteps(c).find(s => s.kind === 'each' && s.value === me), n = plain(e ? e.name : last); return 'First ' + n + ', Second ' + n; }
  if (rng || a.hint === 'a number' || numbers(c).has(me)) {
    for (const t of mine) {
      if (/^sum of/.test(t.right)) return '300';
      if (!isNum(t.right)) continue;
      const v = +t.right;
      if (t.op === 'is') return t.right;
      if (t.op === '<=' || t.op === '<') return tidyNum(v * 0.6, nice(v / 100));
      return tidyNum(v < 1 ? v * 2 : v + 2, nice(v / 100));
    }
    const lim = allows(c).find(x => x.a.value === me && span(x.a.in));
    if (rng) { const lo = +rng[1], hi = +rng[2], top = lim ? Math.min(hi, +resolve(span(lim.a.in)[1]) || hi) : hi; return tidyNum(lo + (top - lo) * 0.6, nice((top - lo) / 100)); }
    const topOf = allSteps(c).find(s => span(s.type) && span(s.type)[1] === me), L = topOf && allows(c).find(x => x.a.value === topOf.name && span(x.a.in) && isNum(span(x.a.in)[1]));
    if (L) return String(4 * span(L.a.in)[1]);
    for (const s of allSteps(c)) { // the top of what an agent may say in one field, when that field is tested
      const l = s.type.includes('\n') && s.type.split('\n').find(l => l.trim().endsWith('..' + me)), t = l && tests.find(t => t.left === s.name + '.' + l.split(':')[0].trim() && isNum(t.right));
      if (t) return String(1.6 * t.right);
    }
    if (allSteps(c).some(s => span(s.type) && span(s.type)[0] === me)) return '60';
    if (allSteps(c).some(s => s.kind === 'calc' && new RegExp('- ' + me.replace('.', '\\.') + '\\b').test(s.value))) return '60';
    return allSteps(c).some(s => [...s.answers.flatMap(x => x.tests)].some(t => t.right === me)) ? '80' : '100';
  }
  if (/authority/.test(a.hint || '')) return 'Dana';
  if (/person|employee/.test(last)) return 'Kim';
  if (a.kind === 'claim' && !a.part) return 'What ' + plain(a.who) + ' wrote';
  return plain(last, true) + ' 1';
}
// Carry the case out as far as it goes. Every question is answered with what is set on the board, and it stops at a person.
function simulate(c) {
  const A = {}, given = c.params.map((p, i) => ((examples.find(e => e.file === state.file) || { values: {} }).values[c.name] || [])[i] || plain(p.name, true) + ' 1');
  sim.asks = {}; sim.told = false;
  for (let i = 0; i < 300; i++) {
    sim.out = JSON.parse(owe.debug(state.src, JSON.stringify({ name: c.name, values: given, answers: A, late: sim.late, before: sim.before })));
    const a = sim.out.ask;
    if (!a) break;
    sim.asks[a.id] = a;
    if (a.try > 0) break; // it was refused
    if (a.kind === 'decision') {
      const p = sim.picks[a.id];
      if (!p || p.i == null && !a.free || p.i >= a.options.length) break;
      A[a.id] = [p.i == null ? p.text : a.options[p.i]];
    } else {
      if (sim.vals[a.id] == null) sim.vals[a.id] = sample(c, a);
      A[a.id] = [sim.vals[a.id]];
    }
  }
}
// What a name of the program is worth in this case, or nothing yet.
function resolve(name) {
  if (isNum(name)) return name;
  const [head, ...rest] = String(name).split('.');
  let v;
  if (sim.out) sim.out.trace.forEach(e => { if (e.name === head && /fact|claim|auto|answer/.test(e.kind)) v = e.value; });
  if (v == null) return undefined;
  if (!rest.length) return v;
  try { v = JSON.parse(v); rest.forEach(k => { v = v[k]; }); return v == null ? undefined : String(v); } catch { return undefined; }
}

// ---- changing the program from the board ----
let dragging = false;
function patch(c, s, f) { // a change of one step. During a drag only the first change is kept for undo
  const st = copy({ ...s, body: [], wires: [] });
  f(st);
  write({ do: 'set', line: s.line, step: st });
}
function write(ch) {
  const r = JSON.parse(owe.edit(state.src, JSON.stringify(ch)));
  sim.oops = '';
  if (!r.error && r.src === state.src) return;
  const v = r.error ? { ok: false, message: r.error } : JSON.parse(owe.check(r.src));
  if (!v.ok) { sim.oops = v.message; draw(); return; }
  if (dragging && dragging.saved) { state.src = r.src; $('src').value = r.src; } else put(r.src);
  if (dragging) dragging.saved = true;
  anew();
  check();
}

// ---- its pieces ----
// A track with things on it that can be dragged, or moved with the arrow keys.
function track(id, lo, hi, step, zones, handles, onTap) {
  const pos = v => Math.max(0, Math.min(100, (v - lo) / (hi - lo || 1) * 100)) + '%';
  const t = el('div', 'track'), rail = el('div', 'rail');
  zones.forEach(z => { if (z.to <= z.from) return; const d = el('div', 'zone ' + z.cls, el('span', '', z.label || '')); d.style.left = pos(z.from); d.style.width = 'calc(' + pos(z.to) + ' - ' + pos(z.from) + ')'; rail.append(d); });
  t.append(rail);
  const move = (h, v) => { const n = tidyNum(Math.max(h.min, Math.min(h.max, v)), step); if (+n !== +h.value) h.set(n); };
  handles.forEach(h => {
    const b = el('div', 'handle ' + h.cls, el('span', 'cap', h.icon ? icon(h.icon) : null, el('b', '', h.text || h.value)));
    b.style.left = pos(+h.value);
    if (+h.value > lo + (hi - lo) * 0.82) b.classList.add('end'); else if (+h.value < lo + (hi - lo) * 0.14) b.classList.add('begin');
    if (h.set) {
      b.tabIndex = 0; b.dataset.k = id + h.cls; b.setAttribute('role', 'slider'); b.setAttribute('aria-label', h.label);
      b.setAttribute('aria-valuemin', h.min); b.setAttribute('aria-valuemax', h.max); b.setAttribute('aria-valuenow', h.value);
      b.addEventListener('keydown', e => {
        const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -10, PageUp: 10 }[e.key];
        if (!d) return;
        e.preventDefault(); move(h, +h.value + d * step);
        const again = document.querySelector('[data-k="' + id + h.cls + '"]'); if (again) again.focus();
      });
      b.addEventListener('pointerdown', e => grab(e, h));
    } else b.classList.add('still');
    t.append(b);
  });
  const grab = (e, h) => { // the pointer is held by the board, which stays while the track is drawn anew under it
    if (e.button) return;
    e.preventDefault(); e.stopPropagation();
    const box = $('pic'), r = rail.getBoundingClientRect(), off = e.clientX - (r.left + r.width * (Math.min(hi, +h.value) - lo) / (hi - lo || 1));
    dragging = { saved: false }; sim.known = true;
    box.classList.add('dragging');
    const go = x => { const v = +tidyNum(Math.max(h.min, Math.min(h.max, lo + (x.clientX - off - r.left) / r.width * (hi - lo))), step); if (v !== +h.value) { h.value = v; h.set(tidyNum(v, step)); } };
    const end = () => { dragging = false; box.classList.remove('dragging'); box.removeEventListener('pointermove', go); box.removeEventListener('pointerup', end); box.removeEventListener('pointercancel', end); };
    try { box.setPointerCapture(e.pointerId); } catch {}
    box.addEventListener('pointermove', go); box.addEventListener('pointerup', end); box.addEventListener('pointercancel', end);
  };
  if (onTap) rail.addEventListener('click', e => { const r = rail.getBoundingClientRect(); move(onTap, lo + (e.clientX - r.left) / r.width * (hi - lo)); });
  return t;
}
function stepper(value, label, set) { // a number with less and more beside it. The number itself can be typed over
  const v = +value, by = v <= 1 ? 0.05 : v <= 12 ? 1 : v <= 60 ? 5 : v <= 200 ? 10 : v <= 1000 ? 50 : 10 ** Math.floor(Math.log10(v)) / 2;
  const i = el('input'); i.type = 'text'; i.inputMode = 'decimal'; i.value = value; i.setAttribute('aria-label', label); i.style.width = Math.max(2, String(value).length) + 1.5 + 'ch';
  i.onchange = () => { if (isNum(i.value)) set(i.value.trim()); else i.value = value; };
  const less = btn('−', '', () => set(tidyNum(Math.max(by < 1 ? by : 0, v - by), nice(by / 10)))), more = btn('+', '', () => set(tidyNum(v + by, nice(by / 10))));
  less.setAttribute('aria-label', label + ', less'); more.setAttribute('aria-label', label + ', more');
  return el('span', 'stepper', less, i, more);
}
function pick(value, label, options, set) { // a word that can be swapped for another one
  const s = el('select', 'pick');
  options.forEach(([v, t]) => s.append(new Option(t, v)));
  s.value = value; s.setAttribute('aria-label', label); s.onchange = () => set(s.value);
  return s;
}
const people = now => { const L = picture.parties.filter(p => p.kind === 'authority').map(p => [p.name, plain(p.name)]); return L.some(x => x[0] === now) ? L : [[now, plain(now)], ...L]; };
const longs = { '30m': '30 minutes', '1h': '1 hour', '4h': '4 hours', '8h': '8 hours', '1d': '1 day', '2d': '2 days', '3d': '3 days', '5d': '5 days', '7d': '7 days', '14d': '14 days', '30d': '30 days' };
const spell = d => longs[d] || d.replace(/^(\d+)([dhm])$/, (_, n, u) => n + ' ' + { d: 'day', h: 'hour', m: 'minute' }[u] + (n === '1' ? '' : 's'));

function board(c) {
  const box = el('div', 'board');
  if (!result || !result.ok) return el('p', 'verdict no', 'This policy isn\'t accepted yet, so no case can be tried. The checker says: ' + (result ? result.message : '') + '. Undo the last change, or open Steps to see where it is.');
  const name = c.name; // the values that are set belong to one policy
  if (sim.file !== state.file + ' ' + name) { simReset(); sim.file = state.file + ' ' + name; }
  simulate(c);
  const setCase = (k, v) => write({ do: 'case', line: c.line, case: copy({ ...c, steps: [], [k]: v }) });
  const long = Object.entries(longs); if (!longs[c.due]) long.unshift([c.due, spell(c.due)]);
  box.append(el('div', 'brief', el('h3', '', plain(c.name, true)), el('span', '', 'owed to ' + plain(c.to))));
  if (sim.oops) box.append(el('p', 'verdict no', 'That can\'t be done: ' + sim.oops + '.'));
  const seen = {}, id = sim.out.id || '';
  sim.out.trace.forEach(e => { if (e.run === id) seen[e.step] = e; });
  stages(c, c.steps, '', seen, box);
  const last = el('details', 'time', el('summary', '', 'Due in ' + spell(c.due) + '. If late, ' + plain(c.escalate) + ' takes over.'),
    el('p', '', 'Due within ', pick(c.due, 'Due within', long, v => setCase('due', v)), '. ', pick(c.owner, 'Owner', people(c.owner), v => setCase('owner', v)), ' answers for it. If late, ', pick(c.escalate, 'Who takes over', people(c.escalate), v => setCase('escalate', v)), ' takes over.'));
  last.open = !!sim.time; last.ontoggle = () => { sim.time = last.open; };
  if (sim.late) last.classList.add('hot');
  // On a wide screen the case stands beside the decision. That only reads well when everything about the case comes first.
  const parts = [...box.querySelectorAll(':scope > .stage, :scope > .every')];
  if (parts.length > 1 && parts[0].matches('.case') && !parts.slice(1).some(p => p.matches('.case, .every'))) {
    const one = el('div', 'side', parts[0], last), two = el('div', 'side', ...parts.slice(1));
    box.classList.add('split'); box.append(one, two);
  } else box.append(last);
  box.append(outcome(c));
  return box;
}
// The steps in groups, in the order of the program: what is known and said, who decides, what is done.
function stages(c, S, pre, seen, box) {
  const own = new Set(); // a claim that is shown on the track of the decision about it
  S.forEach(s => s.kind === 'decision' && s.answers.forEach(a => { const k = S.find(x => x.kind === 'claim' && (a.value === x.name || a.value.startsWith(x.name + ' |') || a.value.startsWith(x.name + '.'))); if (k && span(k.type) && a.value.split(' | ')[0] === k.name) own.add(k); }));
  let group = null, kind = '';
  const open = (k, title) => { if (kind === k) return group; kind = k; group = el('section', 'stage ' + k); group.append(el('h4', '', title)); box.append(group); return group; };
  const mine = s => Object.values(sim.asks).filter(a => a.step === pre + s.key || a.step.startsWith(pre + s.name + ' '));
  S.forEach(s => {
    if (s.kind === 'read' || s.kind === 'claim') {
      if (own.has(s)) return;
      const L = mine(s), g = open('case', 'The case'), T = [...S, ...allSteps(c)].flatMap(x => [...x.tests, ...x.answers.flatMap(y => y.tests)]);
      L.forEach(a => {
        const p = pathOf(a), used = s.kind === 'claim' && !a.part || a.options && a.options.length || numbers(c).has(p) && isNum(sim.vals[a.id]) || T.some(t => t.left === p || t.right === p);
        if (used) return g.append(input(c, a));
        if (!g.more) { g.more = el('details', 'more', el('summary', '', 'Other details of the case')); g.more.open = !!sim.more; g.more.ontoggle = e => { sim.more = e.target.open; }; }
        g.more.append(input(c, a)); g.append(g.more);
      });
      if (!L.length) g.append(el('div', 'in later', face(s.kind === 'claim' ? 'agent' : 'system', s.kind), el('span', 'q1', plain(s.party) + (s.kind === 'claim' ? ' says' : '')), el('small', '', plain(s.tool) + ', once the case gets this far')));
    } else if (s.kind === 'calc') {
      const v = resolve(s.name);
      open('case', 'The case').append(el('div', 'in worked', face('calc', 'calc'), el('span', 'q1', plain(s.name, true)), el('small', '', 'worked out: ' + plain(s.value).replace(/\*/g, '×')), el('b', '', v == null ? '' : v)));
    } else if (s.kind === 'decision') { kind = ''; box.append(fork(c, S, s, pre, seen[pre + s.key])); }
    else if (s.kind === 'effect') {
      const g = open('then', 'What happens'), e = seen[pre + s.key];
      if (e && e.kind === 'did') g.append(effect(s, e));
      else { const k = e ? 'not' : 'yet'; if (!g[k]) { g[k] = el('p', 'rest', e ? 'Not in this case: ' : 'Waiting: '); g.append(g[k]); } else g[k].append(', '); g[k].append(plain(s.party) + ' ' + plain(s.tool)); }
    }
    else if (s.kind === 'each') {
      kind = '';
      const at = pre + s.name, re = new RegExp('^' + at.replace(/[^\w]/g, '\\$&') + '\\[(\\d+)\\]'), items = String(resolve(s.value) || '');
      let n = 0; Object.keys(sim.asks).concat(Object.keys(seen)).forEach(k => { const m = re.exec(k); if (m) n = Math.max(n, +m[1] + 1); });
      let words = []; try { words = JSON.parse(items); } catch {}
      const asked = sim.out.ask && re.exec(sim.out.ask.step), k = Math.min(sim.turn[at] ?? (asked ? +asked[1] : 0), Math.max(0, n - 1));
      const inner = el('div', 'every', el('h4', '', 'For every ' + plain(s.name))), tabs = el('div', 'items');
      for (let i = 0; i < n; i++) { const b = btn(typeof words[i] === 'string' ? words[i] : plain(s.name, true) + ' ' + (i + 1), 'small', () => { sim.turn[at] = i; draw(); }); b.setAttribute('aria-pressed', i === k); tabs.append(b); }
      inner.append(tabs); box.append(inner);
      stages(c, s.body, at + '[' + k + '].', seen, inner);
    }
  });
}
const face = (who, cls) => el('span', 'face ' + cls, icon(who));
// One thing about the case that can be set.
function input(c, a) {
  const row = el('div', 'in ' + a.kind), v = sim.vals[a.id] ?? '', set = x => { sim.vals[a.id] = x; anew(); if (!dragging) sim.turn = {}; draw(); };
  const what = plain(a.part || bare(a.step)), label = plain(a.who) + (a.kind === 'claim' ? ' says' : '') + ': ' + what;
  row.append(face(a.kind === 'claim' ? 'agent' : 'system', a.kind === 'claim' ? 'claim' : 'read'), el('span', 'q1', plain(what, true)), el('small', '', plain(a.who) + (a.kind === 'claim' ? ' says' : '')));
  if (a.options && a.options.length) {
    const g = el('span', 'opts'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label);
    a.options.forEach(o => { const b = btn(plain(o), '', () => set(o)); b.setAttribute('aria-pressed', o === v); g.append(b); });
    row.append(g);
  } else if (isNum(v) && (numbers(c).has(pathOf(a)) || /^a number/.test(a.hint || ''))) {
    const r = /^a number from (\S+) to (\S+)$/.exec(a.hint || ''), t = allows(c).flatMap(x => x.a.tests).find(t => t.left === pathOf(a) && isNum(t.right));
    const top = sim.max[a.id] = sim.max[a.id] || (r ? Math.min(+r[2], 4 * Math.max(+v, 1)) : nice(Math.max(+v, t ? +t.right : 0, +v < 1 && +v > 0 ? 0 : 4) * 2));
    row.classList.add('wide');
    row.append(el('b', '', v), track('v' + a.id, 0, top, nice(top / 100), [{ from: 0, to: +v, cls: a.kind === 'claim' ? 'said' : 'known' }], [{ cls: a.kind === 'claim' ? 'ball' : 'dot', value: v, label, min: 0, max: top, set }]));
  } else {
    const i = el('input'); i.type = 'text'; i.value = v; i.setAttribute('aria-label', label); i.autocomplete = 'off'; i.onchange = () => { if (i.value.trim()) set(i.value.trim()); };
    row.classList.add('words'); row.append(i);
  }
  const no = Object.values(sim.asks).find(x => x.try > 0 && x.step === a.step), m = no && /^(\w+): (.*)$/.exec(no.refused);
  if (no && (m ? m[1] === a.part : no === a)) row.append(el('p', 'refused', 'Refused: ' + (m ? m[2] : no.refused) + '.'));
  return row;
}
// Who decides: the track with the limit on it, and one way out for each line of the decision.
function fork(c, S, s, pre, e) {
  const sec = el('section', 'stage fork'), asking = sim.out.ask && sim.out.ask.step === pre + s.key ? sim.out.ask : null;
  const was = asking ? asking.answers : e ? e.answers : null;
  const range = s.answers.find(a => a.allow && span(a.in)), ask = s.answers.find(a => !a.allow);
  const first = s.answers[0].value.split(' | ')[0], said = S.find(x => x.kind === 'claim' && x.name === first), agent = said ? plain(said.party) : '';
  const a = said && Object.values(sim.asks).find(a => a.step === pre + said.key && !a.part), r = a && /^a number from (\S+) to (\S+)$/.exec(a.hint || '');
  const more = btn('Edit', 'link', () => { state.mode = 'build'; state.sel = null; draw(); choose(c, s); const p = document.querySelector('#pic .panel'); if (p) p.scrollIntoView({ block: 'nearest' }); });
  more.setAttribute('aria-label', 'Edit everything about this decision');
  const now = a && isNum(sim.vals[a.id]) ? ' ' + sim.vals[a.id] : '';
  sec.append(el('div', 'ask1', el('b', 'what', 'Who decides?'), el('span', 'sub', said ? plain(said.party) + ' proposes' + (now || ' an answer') + '.' : (ask || s.answers[0]).value.split(' | ').map(x => plain(x)).join(' or ') + '?'), more));
  if (said && span(said.type) && !a) sec.append(el('p', 'sub', plain(said.party) + ' is asked once the case gets this far.'));
  if (r) {
    const lo = +r[1], hi = +r[2], v = +sim.vals[a.id], over = hi + (hi - lo) * 0.18 || hi + 1, step = nice((hi - lo) / 100);
    const cut = range ? span(range.in) : null, limit = cut ? resolve(cut[1]) : undefined, own = was && range && was[s.answers.indexOf(range)];
    const lit = !own || own.tests.filter(t => t.line !== range.line).every(t => t.holds) && !(own.outcome === 'limit'); // the agent's stretch is there only while its conditions hold
    const L = limit == null ? lo : Math.min(hi, Math.max(lo, +limit)), Z = [];
    if (range && limit != null) Z.push({ from: lo, to: L, cls: 'alone' + (lit ? '' : ' shut'), label: lit ? 'alone' : 'not now' });
    Z.push({ from: L, to: hi, cls: 'person', label: ask ? 'a person decides' : 'not allowed' }, { from: hi, to: over, cls: 'never', label: '' });
    const set = x => { sim.vals[a.id] = x; anew(); draw(); }, H = [], ball = { cls: 'ball', icon: 'agent', value: String(v), label: 'What ' + agent + ' proposes', min: lo, max: over, set };
    if (range && limit != null) H.push({ cls: 'flag', value: String(L), text: 'limit ' + limit, label: 'How far ' + agent + ' may go alone', min: lo, max: hi, set: isNum(cut[1]) ? x => patch(c, s, st => { st.answers[s.answers.indexOf(range)].in = cut[0] + '..' + x; }) : null });
    H.push(ball);
    sec.append(track('d' + a.id, lo, over, step, Z, H, ball), el('div', 'ends', el('span', '', String(lo)), el('span', '', plain(span(said.type)[1]) + (isNum(span(said.type)[1]) ? '' : ' ' + hi)), el('span', '', 'refused')));
    if (a && /^a number from/.test(a.hint || '') && !sim.told && !sim.known) { sim.told = true; sec.append(el('p', 'tip', 'Drag ', el('b', 'rob', icon('agent')), ' to try a case.' + (s.answers.some(x => x.allow && span(x.in) && isNum(span(x.in)[1])) ? ' Drag the limit to move it.' : ''))); }
    if (a.try > 0) sec.append(el('p', 'refused', 'Refused. ' + agent + ' can only propose ' + a.refused.replace(/^it must be /, '') + '.'));
  }
  const ways = el('div', 'ways');
  s.answers.forEach((x, i) => ways.append(way(c, s, x, i, { was: was && was[i], asking, pre, agent, said })));
  if (!s.answers.some(x => x.allow) && r) { // no autonomy yet
    const n = tidyNum(+r[1] + (+r[2] - +r[1]) * 0.2, nice((+r[2] - +r[1]) / 100));
    ways.prepend(el('div', 'way give', el('b', '', agent + ' always has to ask'), btn('Let ' + agent + ' handle small ones alone', 'small', () => patch(c, s, st => st.answers.unshift({ who: c.owner, allow: true, value: said.name, in: span(said.type)[0] + '..' + n, tests: [], total: String(10 * n), times: '' })))));
  }
  sec.append(ways);
  return sec;
}
function way(c, s, x, i, { was, asking, pre, agent, said }) {
  const goes = was && was.outcome === 'applies', w = el('div', 'way ' + (x.allow ? 'auto' : 'human') + (goes ? ' taken' : was ? ' passed' : ''));
  const set = f => patch(c, s, st => f(st.answers[i])), fine = [];
  const known = picture.parties.some(p => p.name === x.who), who = resolve(x.who);
  w.append(el('div', 'top1', face(x.allow ? 'agent' : 'authority', x.allow ? 'claim' : 'decision'), el('b', '', x.allow ? (agent && x.in ? agent + ' goes ahead alone' : 'Goes ahead alone') : known ? el('span', '', pick(x.who, 'Who is asked', people(x.who), v => set(y => { y.who = v; })), ' is asked') : plain(x.who, true) + (who ? ', ' + who + ',' : '') + ' is asked'), goes ? el('span', 'now', 'this case') : null));
  if (x.allow && x.in && !isNum(span(x.in) ? span(x.in)[1] : x.in)) { const k = allSteps(c).find(y => y.kind === 'calc' && span(x.in) && y.name === span(x.in)[1]); w.append(el('p', '', 'up to ' + (k ? plain(k.value).replace(/\*/g, '×') : plain(x.in)))); }
  else if (x.allow && span(x.in)) fine.push(el('p', '', 'up to ', stepper(span(x.in)[1], 'Limit', v => set(y => { y.in = span(x.in)[0] + '..' + v; }))));
  if (x.tests.length) {
    const u = el('ul', 'lights');
    x.tests.forEach((t, j) => {
      const r = was && was.tests.find(q => q.line === t.line), ok = r && !r.error ? r.holds : null;
      const from = allSteps(c).find(y => y.name === t.left.split('.')[0]), field = t.left.split('.')[1];
      const type = from ? field ? ((from.type.split('\n').find(l => l.trim().startsWith(field + ':')) || '').split(':')[1] || '') : from.type : '', opts = type.includes('" | "') ? type.split(' | ').map(o => o.trim()) : null;
      const right = isNum(t.right) && /[<>]/.test(t.op) ? stepper(t.right, plain(t.left), v => set(y => { y.tests[j].right = v; })) : opts && t.op === 'is' ? pick(t.right, plain(t.left), opts.map(o => [o, plain(o)]), v => set(y => { y.tests[j].right = v; })) : el('b', '', plain(t.right));
      const li = el('li', ok == null ? '' : ok ? 'ok' : 'no', el('span', 'light', ok == null ? '' : ok ? '✓' : '✕'), el('span', '', plain(t.left) + ' ' + (SAID[t.op] || t.op) + ' ', right));
      li.firstChild.setAttribute('aria-label', ok == null ? 'not known yet' : ok ? 'holds' : 'does not hold');
      u.append(li);
    });
    u.prepend(el('li', 'cond', x.allow ? 'only when' : 'when'));
    w.append(u);
  }
  if (x.total || x.times) {
    const k = (x.total ? 'total ' : 'times ') + c.name + ' ' + s.name + ' ' + (i + 1), cap = x.total || x.times, used = sim.before[k] || 0, full = was && was.outcome === 'limit';
    fine.push(el('p', '', 'at most ', stepper(cap, 'Limit per day', v => set(y => { y[x.total ? 'total' : 'times'] = v; })), x.total ? ' a day in all' : ' times a day'));
    if (full) w.append(el('p', 'refused', 'Today\'s ' + cap + (x.total ? '' : ' times') + ' would be exceeded, so a person is asked.'));
    fine.push(el('div', 'today', el('small', full ? 'full' : '', full ? 'Used up for today: ' + used : 'Already used today: ' + used), track('u' + k, 0, +cap, nice(+cap / 40), [{ from: 0, to: used, cls: full ? 'known hot' : 'known' }], [{ cls: 'dot', value: String(used), label: 'Already used today', min: 0, max: +cap, set: v => { sim.before[k] = +v; if (!+v) delete sim.before[k]; anew(); draw(); } }])));
  }
  if (x.allow && !x.total && !x.times) fine.push(btn('Set a limit per day', 'link', () => { sim.fine[s.key + i] = true; set(y => { y[x.in ? 'total' : 'times'] = x.in ? String(10 * (+(resolve(span(x.in)[1]) || 50))) : '20'; }); }));
  if (x.allow) {
    fine.push(el('p', 'by', 'allowed in advance by ', pick(x.who, 'Who allows it', people(x.who), v => set(y => { y.who = v; }))));
    if (s.answers.some(y => !y.allow)) fine.push(btn('Always ask a person instead', 'link', () => patch(c, s, st => st.answers.splice(i, 1))));
    const id = s.key + i, d = el('details', 'fine', el('summary', '', (x.total ? x.total + ' a day, ' : x.times ? x.times + ' times a day, ' : 'no limit per day, ') + 'allowed by ' + plain(x.who)), ...fine);
    d.open = !!sim.fine[id]; d.ontoggle = () => { sim.fine[id] = d.open; };
    w.append(d);
  } else if (goes) {
    const id = pre + s.key, ask = asking || sim.asks[id], p = sim.picks[id], exprs = x.value.split(' | ');
    if (ask) {
      const g = el('div', 'choose'); g.append(el('small', '', 'You are ' + (who || plain(x.who)) + '. What do you decide?'));
      ask.options.forEach((o, k) => {
        const isClaim = said && exprs[k] === said.name, b = btn((isClaim ? 'Accept ' : isNum(o) ? 'Decide ' : '') + plain(o), '', () => { sim.picks[id] = { i: k }; sim.late = ''; draw(); });
        b.setAttribute('aria-pressed', !!p && p.i === k); g.append(b);
      });
      if (ask.free) { const f = el('input'); f.type = 'text'; f.placeholder = ask.free === 'number' ? 'or another number' : 'or write your own'; f.setAttribute('aria-label', f.placeholder); f.value = p && p.text || ''; f.onchange = () => { if (f.value.trim()) { sim.picks[id] = { i: null, text: f.value.trim() }; draw(); } }; g.append(f); }
      w.append(g);
    }
  }
  return w;
}
function effect(s, e) {
  const row = el('div', 'do did', face('system', 'effect'), el('b', '', plain(s.party) + ': ' + plain(s.tool)));
  const names = s.args.split(',').map(a => plain(a.split(':')[0].trim())), vals = inside(e.call).split(', '), g = el('span', 'with');
  if (names.length === vals.length) names.forEach((n, i) => g.append(el('span', '', n + ' ', el('b', '', plain(vals[i]))))); else g.append(el('span', '', inside(e.call)));
  row.append(g);
  return row;
}
// The one sentence that says what became of the case. It stays in sight while something is dragged.
function outcome(c) {
  const o = sim.out, a = o.ask, bar = el('div', 'outcome'), say = (cls, head, text, ...more) => { bar.classList.add(cls); bar.append(el('span', 'txt', el('b', '', head), ' ', text), ...more); };
  bar.setAttribute('role', 'status');
  const by = [...new Set(o.trace.filter(e => e.kind === 'answer').map(e => plain(e.who)))], again = btn('Try again', 'small', () => { anew(); draw(); });
  if (o.error) say('stop', 'This case can\'t run.', o.error);
  else if (a && a.try > 0) say('stop', 'Refused.', plain(a.who) + ' went outside what the policy accepts.');
  else if (a) {
    const p = a.answers.find(x => x.outcome === 'applies');
    say('wait', plain(resolve(p ? p.who : a.who) || a.who) + ' is asked.', el('span', 'wide1', 'Nothing happens until there is an answer.'), btn('If nobody answers?', 'small', () => { sim.late = a.id; draw(); }));
  } else if (o.state === 'escalated') say('late', plain(c.escalate) + ' takes over.', o.late ? 'Nobody answered within ' + spell(c.due) + '.' : o.why, again);
  else if (o.state === 'done') say('go', 'Done.', by.length ? by.join(' and ') + ' decided.' : 'Nobody had to be asked.', ...(by.length ? [again] : []));
  else say('stop', 'It stops here.', o.why);
  return bar;
}

// ---- the debugger ----
const dbg = { name: '', values: {}, answers: {}, hist: [], late: '', before: {}, out: null, look: false };
function reset() { Object.assign(dbg, { answers: {}, hist: [], late: '', out: null, look: false }); state.sel = null; state.turn = {}; }
function given(c) {
  const ex = examples.find(e => e.file === state.file), v = ex && ex.values[c.name] || [], mine = dbg.values[c.name] = dbg.values[c.name] || {};
  return c.params.map((p, i) => mine[p.name] ?? (mine[p.name] = v[i] || (p.claimed ? '10' : p.name[0].toUpperCase() + '1')));
}
function run() {
  if (!result || !result.ok) { dbg.out = null; draw(); return; }
  if (!picture.cases.some(c => c.name === dbg.name)) { dbg.name = state.view; }
  const c = picture.cases.find(c => c.name === dbg.name);
  dbg.out = JSON.parse(owe.debug(state.src, JSON.stringify({ name: c.name, values: given(c), answers: dbg.answers, late: dbg.late, before: dbg.before })));
  if (!dbg.look) state.view = dbg.out.ask ? dbg.out.ask.case : dbg.name;
  draw();
}
function answer(id, text) {
  if (!text.trim()) return;
  (dbg.answers[id] = dbg.answers[id] || []).push(text);
  dbg.hist.push(id); dbg.look = false; state.sel = null;
  run();
  settle();
}
function settle() { const p = document.querySelector('#pic .flow .panel') || document.querySelector('#pic .end'); if (p) p.scrollIntoView({ block: 'nearest', behavior: 'auto' }); }
function back() { // one answer less. What was answered on a path that is no longer taken goes with it
  const was = JSON.stringify(dbg.out);
  while (dbg.hist.length) {
    const id = dbg.hist.pop();
    if (id === '\0late') dbg.late = ''; else { dbg.answers[id].pop(); if (!dbg.answers[id].length) delete dbg.answers[id]; }
    state.sel = null; dbg.look = false; run();
    if (JSON.stringify(dbg.out) !== was) break;
  }
  settle();
}
function runOf(c) { // the case that is shown, for the commitment that is open
  const o = dbg.out;
  if (!o) return null;
  return c.name === dbg.name ? o.id : null;
}
function seenAt(c) {
  const id = runOf(c), M = {};
  if (dbg.out) dbg.out.trace.forEach(e => { if (e.run === id) M[e.kind === 'done' ? 'done' : e.step] = e; });
  return key => M[key];
}
function turns(c, key) {
  const id = runOf(c), o = dbg.out, re = new RegExp('^' + key.replace(/[^\w]/g, '\\$&') + '\\[(\\d+)\\]');
  let n = 0;
  if (o) [...o.trace.map(e => [e.run, e.step]), ...(o.ask ? [[o.ask.run, o.ask.step]] : [])].forEach(([r, s]) => { const m = r === id && s.match(re); if (m) n = Math.max(n, +m[1] + 1); });
  return n;
}
function givenFor(c, name) { return c.name === dbg.name ? (dbg.values[c.name] || {})[name] || '' : ''; }
function setup(c) {
  const box = el('div', 'setup');
  if (c.name !== dbg.name) {
    box.append(el('div', 'sub', dbg.name + ' is the case that is running.'), el('div', '', btn('Run a case of ' + c.name + ' instead', 'small', () => { dbg.name = c.name; reset(); run(); })));
    return box;
  }
  const F = el('div', 'fields');
  given(c);
  c.params.forEach(p => {
    const i = el('input'); i.type = 'text'; i.value = dbg.values[c.name][p.name]; i.autocapitalize = 'off'; i.autocomplete = 'off'; i.spellcheck = false;
    i.onchange = () => { if (i.value.trim()) { dbg.values[c.name][p.name] = i.value.trim(); setTimeout(run, 0); } };
    F.append(el('label', '', 'The ' + p.name + (p.claimed ? ', as the opener claims it' : ''), i));
  });
  box.append(F);
  const o = dbg.out, over = o && !o.ask && /done|closed|escalated/.test(o.state);
  const A = el('div', 'actions'), b = btn('Back a step', 'small', back), again = btn('Start again', 'small', () => { reset(); run(); });
  b.disabled = again.disabled = !dbg.hist.length;
  A.append(b, again);
  const late = btn('Let the deadline pass', 'small', () => { dbg.late = o.ask ? o.ask.id : 'end'; dbg.hist.push('\0late'); state.sel = null; dbg.look = false; run(); settle(); });
  late.disabled = !!dbg.late || over || !o || !!o.error;
  A.append(late);
  box.append(A);
  // limits per day only matter when something was used up earlier
  const L = [];
  allSteps(c).forEach(s => s.answers.forEach((a, i) => {
    const what = 'What ' + a.who + ' allowed for ' + s.name;
    if (a.total) L.push(['total ' + c.name + ' ' + s.name + ' ' + (i + 1), what + ' adds up to', a.total]);
    if (a.times) L.push(['times ' + c.name + ' ' + s.name + ' ' + (i + 1), what + ' has been used', a.times]);
  }));
  if (L.length) {
    const D = el('details', '', el('summary', '', 'Earlier today')), G = el('div', 'fields');
    D.open = !!setup.open; D.ontoggle = () => { setup.open = D.open; };
    D.append(el('div', 'sub', 'Fill in what other cases used up today, to see a limit per day being reached.'));
    L.forEach(([k, t, m]) => {
      const i = el('input'); i.type = 'text'; i.inputMode = 'decimal'; i.placeholder = '0 of ' + m; i.value = dbg.before[k] || '';
      i.onchange = () => { const n = parseFloat(i.value); if (n > 0) dbg.before[k] = n; else delete dbg.before[k]; setTimeout(run, 0); };
      G.append(el('label', '', t + (k.startsWith('total') ? '' : ', times'), i));
    });
    D.append(G); box.append(D);
  }
  return box;
}
function explain(answers) { // every line of a decision, and what became of it
  const u = el('ul', 'why');
  answers.forEach(a => {
    const li = el('li', a.outcome === 'applies' ? 'applies' : '');
    li.append(el('b', '', a.who + (a.allow ? ' allows, in advance' : ' decides, when asked')), ': ');
    li.append({ applies: 'this line decides', tests: 'it doesn\'t apply', limit: 'its limit for the day is used up', later: 'not reached, because a line above decided' }[a.outcome] + '.');
    const t = el('ul');
    if (a.outcome !== 'later') { a.tests.forEach(x => t.append(testLine(x))); a.limits.forEach(x => t.append(el('li', /doesn't fit$/.test(x) ? 'nope' : '', x + '.'))); }
    if (t.children.length) li.append(t);
    u.append(li);
  });
  return u;
}
function testLine(x) {
  const right = x.text.endsWith(' ' + x.right) || x.text.endsWith('"' + x.right + '"') ? '' : ', compared with ' + plainly(x.right);
  return el('li', '', el('code', '', x.text), ' ', el('span', x.holds ? 'yes' : 'nope', x.error ? 'can\'t be worked out: ' + x.error : (x.holds ? 'holds' : 'doesn\'t hold') + ', it was ' + (plainly(x.left) || 'empty') + right));
}
function inputs(q, go, label) { // the ways to answer a question
  const A = el('div', 'answer');
  (q.options || []).forEach(o => A.append(btn(o, '', () => go(o))));
  if (!q.options || q.free) {
    const i = el('input'); i.type = 'text'; i.setAttribute('aria-label', 'Your answer');
    i.inputMode = q.free === 'number' || /number/.test(q.hint || '') && !/commas/.test(q.hint || '') ? 'decimal' : 'text';
    i.placeholder = q.free === 'text' ? 'your own words' : q.free === 'number' ? 'a number' : 'answer';
    i.autocapitalize = 'off'; i.autocomplete = 'off'; i.spellcheck = false; i.value = q.value || '';
    i.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); go(i.value); } };
    A.append(i, btn(label, 'go', () => go(i.value)));
    if (matchMedia('(pointer:fine)').matches && !q.value) setTimeout(() => i.focus({ preventScroll: true }), 0);
  }
  return A;
}
function question(q) {
  const p = el('div', 'panel');
  p.append(el('div', 'who4', q.kind === 'decision' ? 'You decide as ' + q.who : 'You answer for ' + q.who + (q.kind === 'claim' ? ', an agent' : ', a system')));
  p.append(el('div', 'q', q.kind === 'decision' ? 'Decide ' + q.name : q.text));
  if (q.hint) p.append(el('div', 'sub', q.kind === 'decision' ? (q.options ? 'Or ' + q.hint : q.hint[0].toUpperCase() + q.hint.slice(1)) + '.' : 'It expects ' + q.hint + '.'));
  if (q.kind === 'done') p.append(el('div', 'sub', 'This is how Owe finds out whether the work is done.'));
  if (q.refused) p.append(el('div', 'said no', 'Your last answer was refused: ' + q.refused + '.' + (q.kind === 'claim' ? ' After three such answers the case escalates.' : '')));
  p.append(inputs(q, t => answer(q.id, t), 'Answer'));
  if (q.answers && q.answers.length > 1) p.append(el('div', 'part', 'Why ' + q.who + ' is asked'), explain(q.answers));
  return p;
}
function past(c, s, e) { // a step that has been, or that hasn't come up yet
  const p = el('div', 'panel'), close = btn('Close', 'x', () => { state.sel = null; draw(); });
  const name = s ? s.kind === 'effect' ? s.party + '.' + s.tool : s.name : 'done';
  p.append(el('div', 'head', el('h3', '', name), close));
  if (!e) { p.append(el('p', 'sub', s && s.kind === 'each' ? 'The steps in it are done once for every item.' : 'The case hasn\'t come to this step.')); return p; }
  p.append(el('p', '', sentence(e)));
  if (e.answers && e.answers.length) p.append(explain(e.answers));
  if (s && s.kind === 'effect' && e.tests && e.tests.length) { const u = el('ul', 'why'); e.tests.forEach(t => u.append(testLine(t))); p.append(u); }
  (e.asked || []).filter(id => (dbg.answers[id] || []).length).forEach(id => {
    const L = dbg.answers[id], part = id.split(' ').pop();
    p.append(el('div', 'lab', e.asked.length > 1 ? 'Change ' + part + ' and run the case again' : 'Change this answer and run the case again'),
      inputs({ value: L[L.length - 1] }, t => { if (!t.trim()) return; dbg.answers[id] = [t]; dbg.look = false; state.sel = null; run(); settle(); }, 'Run again'));
  });
  return p;
}
function sentence(e) {
  const v = plainly(e.value);
  switch (e.kind) {
    case 'fact': return e.call ? e.name + ' is ' + v + ', from ' + e.call + '.' : e.name + ' is ' + v + ', calculated.';
    case 'claim': return e.who + ' claims that ' + e.name + ' is ' + v + '.';
    case 'refused': return 'The answers of ' + e.who + ' couldn\'t be used. ' + e.why + '.';
    case 'auto': return e.name + ' is ' + v + ', allowed by ' + e.who + ' in advance.';
    case 'answer': return e.name + ' is ' + v + ', decided by ' + e.who + ' when asked.';
    case 'did': return e.call + ' would be sent.';
    case 'skip': return 'It isn\'t sent, because not every test holds.';
    case 'done': return e.run + ' is done.';
    case 'escalated': return e.run + ' escalates to ' + e.who + ', because ' + e.why + '.';
    case 'closed': return e.run + ' is closed by ' + e.who + '.';
  }
  return '';
}
const TMARK = { fact: '=', claim: '?', refused: '?', auto: '!', answer: '!', did: '>', skip: '>' };
function ending() {
  const o = dbg.out, out = [];
  if (!o) return out;
  if (o.error) return [el('p', 'verdict no', o.error)];
  if (!o.ask) {
    const why = { done: 'Nothing is left to do.', closed: 'It escalated, and whoever took over has closed it.', escalated: o.why, waiting: (o.why || '').replace(/^waiting for/, 'Waiting for') + '. Go back a step, or let the deadline pass.' }[o.state] || o.why;
    out.push(el('div', 'end', el('span', 'pill ' + o.state, o.state), o.id + '. ' + why + ' Nothing was sent.'));
  }
  if (o.trace.length) {
    const u = el('ol', 'trace');
    o.trace.forEach(e => {
      const b = btn('', '', () => { const hit = picture.cases.find(x => x.name === e.case), s = hit && allSteps(hit).find(s => s.line === e.line); if (!s) return;
        state.view = e.case; dbg.look = true; state.sel = s.line;
        e.step.replace(/(\w+)\[(\d+)\]/g, (_, n, i) => { state.turn[n] = +i; });
        draw(); const p = document.querySelector('#pic .panel'); if (p) p.scrollIntoView({ block: 'center' }); });
      b.append(TMARK[e.kind] ? mark(TMARK[e.kind]) : el('span', 'mark', ''), el('span', '', (e.kind === 'skip' ? e.step.replace(/#\d+$/, '').replace(/^~/, '') + ' isn\'t sent, because not every test holds.' : sentence(e))));
      u.append(el('li', '', b));
    });
    out.push(el('div', 'part', 'What happened'), u);
  }
  return out;
}

// ---- wiring ----
function save() {
  try { localStorage.setItem('owe-playground', JSON.stringify({ src: state.src, file: state.file, mode: state.mode })); } catch {}
}
function setSource(src, file) {
  const same = file === state.file;
  put(src);
  state.file = file; state.sel = null; state.view = ''; state.draft = null; state.party = '';
  if (!same) dbg.values = {};
  dbg.before = {}; dbg.name = ''; reset();
  check();
}
$('picks-label').textContent = examples.length + ' examples';
$('picks').append(new Option('Your own program', '')); // shown when the program is no longer an example as it was written
$('picks').options[0].disabled = $('picks').options[0].hidden = true;
examples.forEach(e => {
  let g = $('picks').lastElementChild;
  if (g.label !== e.group) { g = el('optgroup'); g.label = e.group; $('picks').append(g); }
  g.append(new Option(e.title, e.file));
});
function open_(e) { toggleNew(false); setSource(e.src, e.file); }
$('picks').onchange = () => { const e = examples.find(e => e.file === $('picks').value); if (e) open_(e); };
// A link such as #wire opens that example. The name is taken off the address afterwards, so that reloading keeps later changes.
function linked() {
  const name = location.hash.slice(1).replace(/-/g, '_'), e = name && examples.find(e => e.file === name + '.owe');
  if (e) try { history.replaceState(null, '', location.pathname + location.search); } catch {}
  return e;
}
addEventListener('hashchange', () => { const e = linked(); if (e && ready) open_(e); });
$('new').onclick = () => { if (ready) toggleNew($('fresh').hidden); };
$('edit').onclick = () => { state.editing = !state.editing; show(); if (state.editing) $('src').focus(); };
$('tidy').onclick = () => { put(owe.tidy(state.src)); check(); };
$('undo').onclick = $('undo1').onclick = () => step(state.undo, state.redo);
$('text1').onclick = () => { state.text = !state.text; $('text1').setAttribute('aria-pressed', state.text); $('text1').textContent = state.text ? 'Hide the program text' : 'Show the program text'; draw(); };
$('redo').onclick = () => step(state.redo, state.undo);
$('m-policy').onclick = () => { state.mode = 'policy'; state.sel = null; state.draft = null; state.party = ''; if (ready) { draw(); save(); } };
$('m-build').onclick = () => { state.mode = 'build'; state.sel = null; state.draft = null; if (ready) { draw(); save(); } };
$('m-debug').onclick = () => { state.mode = 'debug'; state.sel = null; state.draft = null; state.party = ''; dbg.look = false; if (dbg.name !== state.view && !dbg.hist.length) { dbg.name = state.view; } if (ready) { run(); save(); } };
$('view').addEventListener('click', e => {
  const l = e.target.closest('.l.step');
  const sel = getSelection(); // someone marking text in this line is copying it, and text marked elsewhere doesn't count
  if (!l || !sel.isCollapsed && String(sel) && sel.containsNode(l, true)) return;
  const hit = stepAt(+l.dataset.n);
  if (!hit) return;
  if (state.view !== hit.c.name) { state.view = hit.c.name; dbg.look = true; }
  if (state.sel === hit.s.line) state.sel = null;
  choose(shownCase(), allSteps(shownCase()).find(s => s.line === hit.s.line));
});
let typing = null; // the text before a stretch of typing, so that undo takes the stretch back
$('src').addEventListener('input', () => {
  if (typing == null) typing = state.src;
  state.src = $('src').value;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (typing !== state.src) { state.undo.push([typing, state.file]); state.redo = []; }
    typing = null; state.sel = null; state.draft = null; state.party = '';
    check();
  }, 250);
});
$('src').addEventListener('keydown', e => {
  if (e.key !== 'Tab' || e.shiftKey) return;
  e.preventDefault();
  const t = $('src'), a = t.selectionStart;
  t.setRangeText('    ', a, t.selectionEnd, 'end');
  t.dispatchEvent(new Event('input'));
});

function start(saved) {
  try { saved = saved && saved.src ? saved : JSON.parse(localStorage.getItem('owe-playground') || 'null'); } catch {}
  if (saved && typeof saved.src === 'string' && saved.src.trim()) {
    state.src = saved.src; state.file = saved.file || 'program.owe';
  }
  const asked = linked();
  if (asked && asked.src !== state.src) { state.undo.push([state.src, state.file]); state.src = asked.src; state.file = asked.file; }
  $('src').value = state.src;
  show();
  const go = new Go();
  const load = WebAssembly.instantiateStreaming
    ? WebAssembly.instantiateStreaming(fetch('owe.wasm'), go.importObject).catch(() => fetch('owe.wasm').then(r => r.arrayBuffer()).then(b => WebAssembly.instantiate(b, go.importObject)))
    : fetch('owe.wasm').then(r => r.arrayBuffer()).then(b => WebAssembly.instantiate(b, go.importObject));
  load.then(r => { go.run(r.instance); ready = true; check(); })
    .catch(() => { $('verdict').className = 'verdict no'; $('verdict').textContent = 'The checker could not be loaded in this browser, so programs can be read here but not checked.'; });
}
const hot = window.claude && window.claude.hot;
if (hot && hot.snapshot) hot.snapshot(() => ({ src: state.src, file: state.file, mode: state.mode }));
if (hot && hot.ready) hot.ready(d => start(d || {})); else start((hot && hot.data) || {});
