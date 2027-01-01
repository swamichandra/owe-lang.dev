// Copyright 2026 Swami Chandrasekaran
// SPDX-License-Identifier: Apache-2.0
// Author: Swami Chandrasekaran
//
// The home page: the film, the wall of examples and the menu.
'use strict';

{
  const film = document.getElementById('film'), play = document.getElementById('play');
  film.controls = false; play.hidden = false; // without this script the browser's own controls are there
  play.onclick = () => { film.controls = true; play.hidden = true; film.focus(); film.play().catch(() => {}); };
  film.addEventListener('ended', () => { film.controls = false; play.hidden = false; film.load(); });
}
// The wall of examples. A card unveils its program under its own row. Once the examples are there, a card stops being a
// link, so that nothing around the page can follow it. Without the examples or without scripts, it stays a link to the playground.
{
  const wall = document.getElementById('wall'), box = document.getElementById('unveil'), code = document.getElementById('unveil-code');
  const words = new Set('agent allows and as authority day decides done due each escalate false if in input is list max may not number of otherwise owe owner party sum system text times to total true'.split(' '));
  const chip = {'=': 'r', '?': 'c', '!': 'd', '>': 'e'};
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
  function line(text) {                       // one line of a program, set like the program at the top of the page
    const out = document.createDocumentFragment();
    if (text.trimStart().startsWith('#')) { out.append(el('span', 'x', text)); return out; }
    const m = /^(\s*(?:[a-z_][a-z0-9_]*\s+)?)([=?!>])(\s.*)$/.exec(text);
    let rest = text;
    if (m && !words.has(m[1].trim())) { out.append(m[1], el('i', 'm ' + chip[m[2]], m[2])); rest = m[3]; }
    for (const part of rest.split(/("[^"]*"|[A-Za-z_][A-Za-z0-9_]*)/)) {
      if (words.has(part)) out.append(el('b', '', part));
      else if (/^[A-Z]/.test(part)) out.append(el('u', '', part));
      else out.append(part);
    }
    return out;
  }
  let open = null;
  function place() {                          // the program goes under the row of its card
    const cards = [...wall.querySelectorAll('.lot')], cols = getComputedStyle(wall).gridTemplateColumns.split(' ').length;
    const last = Math.min(cards.length, Math.ceil((cards.indexOf(open) + 1) / cols) * cols) - 1;
    if (cards[last].nextElementSibling !== box) cards[last].after(box);
  }
  function close() {
    if (open) { open.classList.remove('on'); open.setAttribute('aria-expanded', 'false'); }
    open = null; box.hidden = true;
  }
  function show(card) {
    const all = window.OWE_EXAMPLES || [], ex = all.find(e => e.file === card.dataset.file);
    if (!ex) return false;
    const was = open; close(); if (was === card) return true;
    open = card; card.classList.add('on'); card.setAttribute('aria-expanded', 'true');
    document.getElementById('unveil-t').textContent = card.querySelector('.t').textContent;
    document.getElementById('unveil-says').textContent = card.dataset.says;
    document.getElementById('unveil-open').href = card.dataset.href;
    const lines = ex.src.replace(/\s+$/, '').split('\n');
    while (lines.length && (lines[0].startsWith('#') || !lines[0].trim())) lines.shift();   // the card already says what the comment says
    code.replaceChildren(); lines.forEach((l, i) => code.append(line(l), i < lines.length - 1 ? '\n' : ''));
    place(); box.hidden = false;
    box.scrollIntoView({block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'});
    return true;
  }
  addEventListener('DOMContentLoaded', () => {   // the examples load before this, or not at all
    if (!window.OWE_EXAMPLES) return;
    wall.querySelectorAll('.lot').forEach(card => {
      card.dataset.href = card.getAttribute('href'); card.removeAttribute('href');
      card.setAttribute('role', 'button'); card.tabIndex = 0;
      card.setAttribute('aria-expanded', 'false'); card.setAttribute('aria-controls', 'unveil');
    });
    wall.addEventListener('click', e => { const card = e.target.closest('.lot'); if (card) { e.preventDefault(); show(card); } });
    wall.addEventListener('keydown', e => {
      const card = e.target.closest('.lot');
      if (card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); show(card); }
    });
  });
  document.getElementById('unveil-close').onclick = () => { const c = open; close(); if (c) c.focus(); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && open) { const c = open; close(); c.focus(); } });
  addEventListener('resize', () => { if (open) place(); });
}
// The menu marks the section that is being read.
{
  const links = [...document.querySelectorAll('.nav .menu a[href^="#"]')];
  const at = new IntersectionObserver(all => all.forEach(x => {
    const a = links.find(l => l.hash === '#' + x.target.getAttribute('aria-labelledby'));
    if (a) { if (x.isIntersecting) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); }
  }), {rootMargin: '-30% 0px -65% 0px'});
  document.querySelectorAll('section[aria-labelledby]').forEach(s => at.observe(s));
  const menu = document.getElementById('menu');   // on a phone it opens over the page, and a choice closes it
  menu.addEventListener('click', e => { if (e.target.closest('a') && menu.matches(':popover-open')) menu.hidePopover(); });
}
