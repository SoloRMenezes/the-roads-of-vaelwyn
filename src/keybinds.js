(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.VaelwynKeys = api;
})(globalThis, function () {
  'use strict';
  // The first code is the logical code used by gameplay. Extra codes are
  // equivalent physical keys until the action is rebound.
  const groups = [
    ['movement', [
      ['KeyW','Forward','Avançar'], ['KeyS','Backward','Recuar'],
      ['KeyA','Strafe left','Deslocar à esquerda'], ['KeyD','Strafe right','Deslocar à direita'],
      ['Space','Jump / ascend','Saltar / subir'], ['ShiftLeft','Sprint','Correr','ShiftRight'],
      ['ControlLeft','Dive / descend','Mergulhar / descer','ControlRight']
    ]],
    ['panels', [
      ['KeyG','Grimoire','Grimório'], ['KeyH','Quick binds','Atalhos de feitiços'],
      ['KeyE','Inventory','Inventário'], ['KeyM','Map','Mapa'], ['KeyP','Paths','Caminhos'],
      ['KeyR','Weave spells','Combinar feitiços']
    ]],
    ['actions', [
      ['KeyF','Guard / parry','Defender / aparar'], ['KeyQ','Drop item','Largar item'],
      ['KeyU','Unequip weapon','Guardar arma'], ['KeyI','Camera closer','Aproximar câmara'],
      ['KeyO','Camera farther','Afastar câmara'], ['Tab','Next spell page','Página seguinte de feitiços'],
      ['KeyT','Test bench','Bancada de teste']
    ]],
    ['spells', [['KeyZ','Spell 1','Feitiço 1'],['KeyX','Spell 2','Feitiço 2'],
      ['KeyC','Spell 3','Feitiço 3'],['KeyV','Spell 4','Feitiço 4'],['KeyB','Spell 5','Feitiço 5']]],
    ['items', Array.from({length: 9}, (_, i) => ['Digit' + (i + 1), 'Item slot ' + (i + 1), 'Espaço de item ' + (i + 1)])]
  ];
  const entries = groups.flatMap(([, rows]) => rows);
  const valid = code => typeof code === 'string' &&
    /^(Key[A-Z]|Digit[0-9]|Space|ShiftLeft|ShiftRight|ControlLeft|ControlRight|AltLeft|AltRight|Tab|Backquote|Minus|Equal|BracketLeft|BracketRight|Semicolon|Quote|Comma|Period|Slash|Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown|Insert|Delete)$/.test(code);
  const defaults = () => Object.fromEntries(entries.map(([id,,, ...aliases]) => [id, [id, ...aliases]]));
  function sanitize(raw) {
    const out = defaults(), used = new Set();
    if (!raw || typeof raw !== 'object') return out;
    // Accept a complete, unique mapping only. Corrupt settings fall back safely.
    for (const [id] of entries) {
      const codes = raw[id];
      if (!Array.isArray(codes) || !codes.length || codes.some(c => !valid(c) || used.has(c)) ||
          new Set(codes).size !== codes.length) return out;
      codes.forEach(c => used.add(c));
    }
    return Object.fromEntries(entries.map(([id]) => [id, raw[id].slice()]));
  }
  function reverse(bindings) {
    const map = new Map();
    for (const [id] of entries) for (const code of bindings[id]) map.set(code, id);
    return map;
  }
  function rebind(bindings, id, code) {
    if (!valid(code) || !Object.hasOwn(bindings, id)) return null;
    const owner = reverse(bindings).get(code);
    const next = Object.fromEntries(Object.entries(bindings).map(([k, v]) => [k, v.slice()]));
    if (owner === id) return next;
    if (owner) next[owner] = next[id];
    next[id] = [code];
    return next;
  }
  function display(code) {
    return ({ Space: 'Space', ShiftLeft: 'Left Shift', ShiftRight: 'Right Shift',
      ControlLeft: 'Left Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Left Alt',
      AltRight: 'Right Alt', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[',
      BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/' })[code] ||
      String(code || '').replace(/^(Key|Digit|Arrow)/, '');
  }
  return { groups, defaults, sanitize, reverse, rebind, valid, display };
});
