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
    // The cover is outside the numbered leaves. Pages 1–2 always form
    // the search and index spread, and the first chapter begins on 3.
    const out = [{ type: 'cover' }, { type: 'search' }, { type: 'index', groups }];
    for (const g of groups) {
      out.push({ type: 'element', element: g.element, count: g.spells.length });
      for (const spell of g.spells) out.push({ type: 'spell', spell });
    }
    for (let i = 0; i < 4; i++) out.push({ type: 'blank' });
    if ((out.length - 1) % 2) out.push({ type: 'blank' });
    out.push({ type: 'back' });
    return out;
  }
  function spreadStart(index, pages) {
    if (index <= 0) return 0;
    if (index >= pages.length - 1) return pages.length - 1;
    return index % 2 ? index : index - 1;
  }
  // Small engraved diagrams used by chapter and spell leaves.
  function engraving(element, form, id) {
    const motifs = {
      fire: '<path d="M0 26 C-23 13 -15 -3 -5 -12 C-6 2 3 2 5 -25 C22 -9 24 11 0 26Z M0 20 Q-8 9 2 0 Q11 13 0 20Z"/>',
      wind: '<path d="M-25 -9 H9 C27 -9 24 -26 13 -24 M-29 1 H20 C34 1 32 17 20 17 M-19 12 H5 C18 12 17 27 7 27"/>',
      water: '<path d="M0 -28 Q-27 4 -19 15 Q0 37 19 15 Q27 4 0 -28Z M-13 12 Q0 23 13 12"/>',
      earth: '<path d="M-28 18 L-13 -13 L-2 -3 L9 -25 L29 18Z M-13 -13 L-5 18 M9 -25 L13 18 M-2 -3 L5 18"/>',
      plant: '<path d="M0 28 V-24 M0 10 Q-26 8 -23 -15 Q-2 -15 0 10 M0 -2 Q23 -5 22 -25 Q1 -22 0 -2"/>',
      light: '<circle r="13"/>' + Array.from({length: 12}, (_, i) => '<path transform="rotate(' + i*30 + ')" d="M0 -19 V-29"/>').join(''),
      arcane: '<path d="M0 -29 L25 0 L0 29 L-25 0Z M0 -17 L15 0 L0 17 L-15 0Z M-25 0 H25 M0 -29 V29"/>',
      storm: '<path d="M5 -30 L-14 3 H1 L-5 30 L19 -8 H4 L12 -30Z"/>'
    };
    const forms = {
      projectile: '<path d="M22 76 Q70 27 137 47 M28 89 Q78 45 144 59 M42 98 Q93 68 151 71"/><circle cx="158" cy="58" r="13"/><path d="M151 58 H165 M158 51 V65"/>',
      beam: '<path d="M20 59 L160 43 M20 69 L160 66 M20 79 L160 89 M35 68 L146 54 M35 73 L146 76"/>',
      cone: '<path d="M22 67 Q91 30 157 22 M22 67 Q96 68 168 67 M22 67 Q90 106 157 112 M151 22 Q182 67 151 112"/>',
      field: '<ellipse cx="93" cy="80" rx="72" ry="25"/><ellipse cx="93" cy="80" rx="51" ry="17"/><path d="M25 79 Q49 30 93 23 Q141 31 163 79 M93 23 V55"/>',
      tether: '<circle cx="25" cy="68" r="12"/><circle cx="161" cy="68" r="12"/><path d="M37 62 Q65 34 92 65 T149 62 M37 73 Q65 100 92 70 T149 73"/>',
      pulse: '<ellipse cx="93" cy="73" rx="69" ry="35"/><ellipse cx="93" cy="73" rx="49" ry="25"/><ellipse cx="93" cy="73" rx="29" ry="15"/>',
      self: '<path d="M93 19 L140 37 V69 Q139 96 93 116 Q47 96 46 69 V37Z M93 29 L129 43 V68 Q128 89 93 105 Q58 89 57 68 V43Z"/>',
      flight: '<path d="M30 106 Q92 92 145 22 M37 113 Q104 94 156 28 M24 94 Q80 78 132 18 M115 23 L145 22 L147 47"/>'
    };
    const motif = motifs[element] || motifs.arcane;
    const ticks = Array.from({length: 24}, (_, i) =>
      '<path transform="rotate(' + i * 15 + ' 93 66)" d="M93 11 V' + (i % 3 ? 15 : 19) + '"/>').join('');
    if (form === 'chapter') {
      return '<svg class="bookEngraving chapterSeal" viewBox="0 0 186 132" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1">' +
        '<circle cx="93" cy="66" r="52"/><circle cx="93" cy="66" r="44"/><circle cx="93" cy="66" r="36"/>' +
        ticks + '<g transform="translate(93 66)" stroke-width="1.7">' + motif + '</g></svg>';
    }
    let drawing = forms[form] || forms.pulse;
    if (id === 'fireball' || id === 'manasphere') {
      drawing = '<path d="M18 88 Q65 29 133 47 M24 96 Q75 50 131 57 M37 104 Q84 69 132 72"/>' +
        '<circle cx="151" cy="60" r="20"/><circle cx="151" cy="60" r="14"/><path d="M141 62 Q151 42 160 60 Q155 76 144 64"/>';
    } else if (['icearrows', 'spears', 'petalsteel', 'rockshot', 'judgement', 'judradjim'].includes(id)) {
      drawing = [-22, 0, 22].map(d => '<g transform="translate(0 ' + d + ')">' +
        '<path d="M26 70 Q87 55 146 55 L135 48 M146 55 L135 63 M39 75 Q88 62 128 61"/></g>').join('');
    }
    const motifAt = form === 'projectile' ? 'translate(151 60) scale(.30)' : 'translate(93 67) scale(.48)';
    return '<svg class="bookEngraving" viewBox="0 0 186 132" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round">' +
      '<path opacity=".45" d="M8 16 V8 H18 M168 8 H178 V16 M8 116 V124 H18 M168 124 H178 V116 M13 66 H173" stroke-dasharray="2 4"/>' +
      drawing + '<g transform="' + motifAt + '" stroke-width="2">' + motif + '</g></svg>';
  }
  function cleanBinds(raw, ids) {
    return Array.from({ length: 20 }, (_, i) => Array.isArray(raw) && ids.includes(raw[i]) ? raw[i] : null);
  }
  function defaults(ids) { return cleanBinds(ids.slice(0, 20), ids); }
  return { keys, elements, designs, colours, pages, spreadStart, engraving, cleanBinds, defaults };
});
