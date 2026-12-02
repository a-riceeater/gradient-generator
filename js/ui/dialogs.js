/* Modal dialogs: generic modal, text prompt, confirm, custom size and shortcut help. */
(function (GS) {
  'use strict';
  const { h } = GS.ui;

  /* opts: { wide, onClose, footer: [elements], note } */
  function modal(title, body, opts) {
    const o = opts || {};
    const close = () => {
      back.remove();
      document.removeEventListener('keydown', onKey, true);
      if (o.onClose) o.onClose();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
      }
    };
    const footer = o.footer ? h('footer', {}, [o.note ? h('span', { class: 'note', text: o.note }) : null].concat(o.footer)) : null;
    const box = h('div', { class: 'modal' + (o.wide ? ' wide' : '') }, [
      h('header', {}, [title, h('button', { class: 'btn icon x', html: '✕', onclick: close, title: 'Close (Esc)' })]),
      h('div', { class: 'body' }, [body]),
      footer,
    ]);
    const back = h('div', { class: 'modal-back' }, [box]);
    back.addEventListener('pointerdown', (e) => {
      if (e.target === back) close();
    });
    document.addEventListener('keydown', onKey, true);
    document.body.appendChild(back);
    return { el: box, back, close, footer };
  }

  function prompt(title, label, value) {
    return new Promise((resolve) => {
      let done = false;
      const input = h('input', { type: 'text', value: value || '', style: { width: '100%' } });
      const finish = (v) => {
        if (done) return;
        done = true;
        m.close();
        resolve(v);
      };
      const ok = GS.ui.button('OK', () => finish(input.value.trim() || null), { cls: 'primary' });
      const cancel = GS.ui.button('Cancel', () => finish(null));
      const m = modal(title, h('div', {}, [h('p', { class: 'hint', text: label }), input]), { footer: [cancel, ok], onClose: () => finish(null) });
      input.addEventListener('keydown', (e) => e.key === 'Enter' && ok.click());
      setTimeout(() => input.select(), 0);
    });
  }

  function confirm(title, text, okLabel) {
    return new Promise((resolve) => {
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        m.close();
        resolve(v);
      };
      const ok = GS.ui.button(okLabel || 'OK', () => finish(true), { cls: 'primary' });
      const m = modal(title, h('p', { text }), { footer: [GS.ui.button('Cancel', () => finish(false)), ok], onClose: () => finish(false) });
      setTimeout(() => ok.focus(), 0);
    });
  }

  function customSize(w, h0) {
    return new Promise((resolve) => {
      let done = false;
      const max = GS.state.MAX_DIM;
      const wi = h('input', { type: 'number', min: 16, max, value: w, style: { width: '110px' } });
      const hi = h('input', { type: 'number', min: 16, max, value: h0, style: { width: '110px' } });
      const finish = (v) => {
        if (done) return;
        done = true;
        m.close();
        resolve(v);
      };
      const ok = GS.ui.button('Apply', () => {
        const W = Math.round(+wi.value);
        const H = Math.round(+hi.value);
        if (!(W >= 16 && H >= 16 && W <= max && H <= max)) return GS.ui.toast('Width and height must be between 16 and ' + max + ' px.');
        finish({ w: W, h: H });
      }, { cls: 'primary' });
      const body = h('div', {}, [
        h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Width (px)' }), wi]),
        h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Height (px)' }), hi]),
        h('p', { class: 'hint', text: 'Layouts are stored relative to the canvas, so changing size keeps the composition.' }),
      ]);
      const m = modal('Custom canvas size', body, { footer: [GS.ui.button('Cancel', () => finish(null)), ok], onClose: () => finish(null) });
      [wi, hi].forEach((i) => i.addEventListener('keydown', (e) => e.key === 'Enter' && ok.click()));
    });
  }

  const SHORTCUTS = [
    ['Randomize palette', 'P'],
    ['Randomize composition', 'R'],
    ['Randomize everything', 'Shift + R'],
    ['Undo / Redo', 'Ctrl + Z / Ctrl + Shift + Z, Ctrl + Y'],
    ['Add splatter', 'N'],
    ['Duplicate selected splatter', 'Ctrl + D'],
    ['Delete selected splatter', 'Delete / Backspace'],
    ['Hide / show selected splatter', 'H'],
    ['Move layer up / down', ']  /  ['],
    ['Nudge selected splatter', 'Arrow keys (Shift = 10×)'],
    ['Select next / previous layer', 'Tab / Shift + Tab'],
    ['Deselect (edit gradient)', 'Esc'],
    ['Toggle grain', 'G'],
    ['Extract colors from image', 'I  (or paste / drop an image)'],
    ['Export', 'Ctrl + E'],
    ['Batch variations', 'Ctrl + B'],
    ['Save preset', 'Ctrl + S'],
    ['Open preset JSON', 'Ctrl + O'],
    ['Show this help', '?'],
  ];

  function shortcuts() {
    const rows = SHORTCUTS.map(([a, k]) => h('tr', {}, [h('td', { text: a }), h('td', { html: k.split(/(\s\+\s|\s\/\s|,\s)/).map((p) => (/^\s|^,/.test(p) ? p : '<kbd>' + p + '</kbd>')).join('') })]));
    modal('Keyboard shortcuts', h('table', { class: 'kbd-table' }, rows));
  }

  GS.dialogs = { modal, prompt, confirm, customSize, shortcuts };
})(window.GS = window.GS || {});
