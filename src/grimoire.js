(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynGrimoire = api;
})(globalThis, function () {
  'use strict';
  const keys = ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB'];
  const elements = ['fire', 'wind', 'water', 'earth', 'plant', 'light', 'arcane', 'storm'];
  const designs = ['Sunseal', 'Moonwing', 'Verdant', 'Diamond'];
  const colours = ['#713746', '#304d72', '#315b48', '#79623e', '#50416e'];
  function pages(spells) {
    const groups = elements.map(element => ({ element, spells: spells.filter(s => s.element === element) })).filter(g => g.spells.length);
    const out = [{ type: 'cover' }, { type: 'index', groups }];
    for (const g of groups) {
      out.push({ type: 'element', element: g.element });
      for (const spell of g.spells) out.push({ type: 'spell', spell });
    }
    for (let i = 0; i < 4; i++) out.push({ type: 'blank' });
    out.push({ type: 'back' }); return out;
  }
  function cleanBinds(raw, ids) {
    return Array.from({ length: 20 }, (_, i) => Array.isArray(raw) && ids.includes(raw[i]) ? raw[i] : null);
  }
  function defaults(ids) { return cleanBinds(ids.slice(0, 20), ids); }
  return { keys, elements, designs, colours, pages, cleanBinds, defaults };
});
