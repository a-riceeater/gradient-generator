/* Small DOM helpers and bound controls. Every control has sync(), which refreshes it
   from the store without disturbing a control the user is currently editing. */
(function (GS) {
  'use strict';

  function h(tag, attrs, children) {
    const el = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (v == null || v === false) return;
      if (k === 'class') el.className = v;
      else if (k === 'html') el.innerHTML = v;
      else if (k === 'text') el.textContent = v;
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    [].concat(children || []).forEach((c) => {
      if (c == null || c === false) return;
      el.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
    });
    return el;
  }

  const commit = () => GS.app.store.commit();

  function fmtValue(spec, v) {
    if (spec.fmt) return spec.fmt(v);
    if (spec.pct) return Math.round(v * 100) + '%';
    if (spec.unit) return Math.round(v) + spec.unit;
    const dec = spec.step >= 1 ? 0 : spec.step >= 0.1 ? 1 : 2;
    return v.toFixed(dec);
  }
  function parseValue(spec, text) {
    if (spec.parse) {
      const v = spec.parse(text);
      return isFinite(v) ? v : null;
    }
    const n = parseFloat(String(text).replace(/[^0-9.\-]/g, ''));
    if (!isFinite(n)) return null;
    return spec.pct ? n / 100 : n;
  }

  /* Labeled slider with an editable value box. Double-click the label to reset. */
  function slider(spec) {
    const range = h('input', { type: 'range', min: spec.min, max: spec.max, step: spec.step || 0.01 });
    const box = h('input', { type: 'text', class: 'val' });
    const label = h('label', { text: spec.label, title: spec.def != null ? 'Double-click to reset' : null });
    const el = h('div', { class: 'field' }, [h('div', { class: 'top' }, [label, box]), range]);
    const paint = (v) => {
      range.style.setProperty('--p', ((v - spec.min) / (spec.max - spec.min)) * 100 + '%');
    };
    range.addEventListener('input', () => {
      const v = parseFloat(range.value);
      paint(v);
      box.value = fmtValue(spec, v);
      spec.set(v);
    });
    range.addEventListener('change', commit);
    const fromBox = () => {
      const v = parseValue(spec, box.value);
      if (v == null) return sync(true);
      spec.set(Math.min(spec.max, Math.max(spec.min, v)));
      commit();
      sync(true);
    };
    box.addEventListener('change', fromBox);
    box.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') box.blur();
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const step = (spec.step || 0.01) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
        spec.set(Math.min(spec.max, Math.max(spec.min, spec.get() + step)));
        sync(true);
      }
    });
    label.addEventListener('dblclick', () => {
      if (spec.def == null) return;
      spec.set(spec.def);
      commit();
      sync(true);
    });
    function sync(force) {
      const v = spec.get();
      if (v == null) return;
      if (force || document.activeElement !== range) range.value = v;
      if (force || document.activeElement !== box) box.value = fmtValue(spec, v);
      paint(v);
    }
    el.sync = sync;
    sync(true);
    return el;
  }

  function select(spec) {
    const sel = h('select', {}, spec.options.map(([v, l]) => h('option', { value: v, text: l })));
    sel.addEventListener('change', () => {
      spec.set(sel.value);
      commit();
    });
    const el = spec.label ? h('div', { class: 'row' }, [h('span', { class: 'lbl', text: spec.label }), sel]) : sel;
    el.sync = () => {
      const v = spec.get();
      if (sel.value !== String(v)) sel.value = v;
    };
    el.sync();
    el.input = sel;
    return el;
  }

  function check(spec) {
    const box = h('input', { type: 'checkbox' });
    box.addEventListener('change', () => {
      spec.set(box.checked);
      commit();
    });
    const el = h('label', { class: 'check', title: spec.title }, [box, spec.label]);
    el.sync = () => (box.checked = !!spec.get());
    el.sync();
    return el;
  }

  /* Native color picker chip + HEX text box. */
  function color(spec) {
    const picker = h('input', { type: 'color' });
    const chip = h('span', { class: 'chip' }, [picker]);
    const text = h('input', { type: 'text', maxlength: 9, spellcheck: 'false' });
    picker.addEventListener('input', () => {
      spec.set(picker.value);
      text.value = picker.value;
      chip.style.background = picker.value;
    });
    picker.addEventListener('change', commit);
    text.addEventListener('change', () => {
      const hex = GS.color.normalizeHex(text.value);
      if (hex) {
        spec.set(hex);
        commit();
      }
      el.sync(true);
    });
    text.addEventListener('keydown', (e) => e.key === 'Enter' && text.blur());
    const parts = [chip, text].concat(spec.extra || []);
    const el = spec.label ? h('div', { class: 'row' }, [h('span', { class: 'lbl', text: spec.label }), h('div', { class: 'color-field' }, parts)]) : h('div', { class: 'color-field' }, parts);
    el.sync = (force) => {
      const v = spec.get();
      chip.style.background = v;
      if (force || document.activeElement !== picker) picker.value = v;
      if (force || document.activeElement !== text) text.value = v;
    };
    el.sync(true);
    return el;
  }

  function button(label, onClick, opts) {
    const o = opts || {};
    const b = h('button', { class: 'btn' + (o.cls ? ' ' + o.cls : ''), title: o.title, type: 'button' });
    b.innerHTML = (o.icon ? GS.icons[o.icon] : '') + (label ? '<span>' + label + '</span>' : '');
    b.addEventListener('click', onClick);
    return b;
  }

  function section(title, opts) {
    const o = opts || {};
    const sum = h('summary', {}, [title].concat(o.extra ? [h('span', { class: 'sum-extra' }, o.extra)] : []));
    const d = h('details', { class: o.sub ? 'sub' : 'section' }, [sum]);
    const key = 'gs.open.' + (o.key || title);
    const saved = sessionStorage.getItem(key);
    d.open = saved != null ? saved === '1' : o.open !== false;
    d.addEventListener('toggle', () => sessionStorage.setItem(key, d.open ? '1' : '0'));
    return d;
  }

  /* Popup menu at an element or point. items: [{label, onClick, key, danger} | 'div' | {title}] */
  function menu(anchor, items) {
    closeMenus();
    const m = h('div', { class: 'menu' });
    items.forEach((it) => {
      if (it === 'div') return m.appendChild(h('div', { class: 'div' }));
      if (it.title) return m.appendChild(h('div', { class: 'title', text: it.title }));
      m.appendChild(
        h('div', { class: 'item' + (it.danger ? ' danger' : ''), onclick: () => { closeMenus(); it.onClick(); } }, [
          h('span', { text: it.label }),
          it.key ? h('span', { class: 'k', text: it.key }) : null,
        ])
      );
    });
    document.body.appendChild(m);
    const r = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : { left: anchor.x, bottom: anchor.y, right: anchor.x };
    const mw = m.offsetWidth;
    const mh = m.offsetHeight;
    m.style.left = Math.max(6, Math.min(window.innerWidth - mw - 6, r.left)) + 'px';
    m.style.top = Math.max(6, Math.min(window.innerHeight - mh - 6, r.bottom + 4)) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', outside, true), 0);
    function outside(e) {
      if (!m.contains(e.target)) closeMenus();
    }
    m.cleanup = () => document.removeEventListener('pointerdown', outside, true);
    return m;
  }
  function closeMenus() {
    document.querySelectorAll('.menu').forEach((m) => {
      if (m.cleanup) m.cleanup();
      m.remove();
    });
  }

  let toastTimer = null;
  function toast(msg, ms) {
    document.querySelectorAll('.toast').forEach((t) => t.remove());
    const t = h('div', { class: 'toast', text: msg });
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      t.style.opacity = '0';
      setTimeout(() => t.remove(), 300);
    }, ms || 2200);
  }

  function status(msg) {
    const s = document.getElementById('status');
    if (s) s.textContent = msg;
  }

  GS.ui = { h, slider, select, check, color, button, section, menu, closeMenus, toast, status, fmtValue };
})(window.GS = window.GS || {});
