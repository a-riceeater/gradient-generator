/* Image color extraction dialog: import (file / paste / drop), pick and adjust swatches,
   optionally build a harmonized palette inspired by the image, then apply. */
(function (GS) {
  'use strict';
  const { h, button } = GS.ui;

  let current = null;

  function open(blob) {
    if (current) {
      if (blob) current.load(blob);
      return;
    }
    const st = { swatches: [], mode: 'exact', harmonized: [], seed: GS.random.newSeed(), bitmap: null };
    const imgBox = h('div', { class: 'extract-img', text: 'Click to choose an image, paste one (Ctrl+V) or drop it here' });
    const file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' } });
    const swDom = h('div', { class: 'ex-swatches' });
    const compDom = h('div', { class: 'ex-swatches' });
    const harmDom = h('div', { class: 'ex-swatches' });
    const modeSel = h('select', {}, [
      h('option', { value: 'exact', text: 'Use the selected colors exactly' }),
      h('option', { value: 'harmonize', text: 'Generate a harmonized palette inspired by the image' }),
    ]);
    const regen = button('Regenerate', () => {
      st.seed = GS.random.newSeed();
      harmonize();
    }, { icon: 'dice', cls: 'small' });
    const harmWrap = h('div', { style: { display: 'none' } }, [h('div', { class: 'row' }, [h('span', { class: 'lbl', text: 'Harmonized palette' }), regen]), harmDom]);
    const body = h('div', { class: 'extract-wrap' }, [
      h('div', {}, [imgBox, file, h('p', { class: 'hint', text: 'Colors are clustered in OKLab (k-means) and sorted by how much of the image they cover.' })]),
      h('div', {}, [
        h('div', { class: 'hint', text: 'Dominant colors: click to select, use the strip below a swatch to adjust it.' }), swDom,
        h('div', { class: 'hint', text: 'Complementary colors' }), compDom,
        h('div', { class: 'row' }, [modeSel]), harmWrap,
      ]),
    ]);
    const apply = button('Apply palette', () => {
      const list = st.mode === 'harmonize' ? st.harmonized : st.swatches.filter((s) => s.on).map((s) => s.hex);
      if (!list.length) return GS.ui.toast('Select at least one color.');
      GS.app.applyColors(list.slice(0, GS.MAX_STOPS));
      m.close();
      GS.ui.toast('Applied ' + Math.min(list.length, GS.MAX_STOPS) + ' colors from the image');
    }, { cls: 'primary' });
    const m = GS.dialogs.modal('Extract colors from image', body, {
      wide: true,
      footer: [button('Cancel', () => m.close()), apply],
      note: 'Up to ' + GS.MAX_STOPS + ' colors are used.',
      onClose: () => {
        current = null;
        document.removeEventListener('paste', onPaste);
      },
    });

    imgBox.addEventListener('click', () => file.click());
    file.addEventListener('change', () => file.files[0] && load(file.files[0]));
    body.addEventListener('dragover', (e) => e.preventDefault());
    body.addEventListener('drop', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
      if (f) load(f);
    });
    const onPaste = (e) => {
      const item = [...(e.clipboardData ? e.clipboardData.items : [])].find((i) => i.type.startsWith('image/'));
      if (item) {
        e.preventDefault();
        load(item.getAsFile());
      }
    };
    document.addEventListener('paste', onPaste);
    modeSel.addEventListener('change', () => {
      st.mode = modeSel.value;
      harmWrap.style.display = st.mode === 'harmonize' ? '' : 'none';
      if (st.mode === 'harmonize') harmonize();
    });

    async function load(b) {
      try {
        st.bitmap = await GS.extract.loadBitmap(b);
      } catch (e) {
        return GS.ui.toast('Could not read that image.');
      }
      const c = document.createElement('canvas');
      c.width = Math.min(440, st.bitmap.width);
      c.height = Math.round((c.width / st.bitmap.width) * st.bitmap.height);
      c.getContext('2d').drawImage(st.bitmap, 0, 0, c.width, c.height);
      imgBox.innerHTML = '';
      imgBox.appendChild(c);
      const res = GS.extract.extract(st.bitmap, { k: 9, seed: 11 });
      st.swatches = res.dominant.map((s, i) => Object.assign(s, { on: i < Math.min(5, GS.MAX_STOPS) })).concat(res.complements.map((s) => Object.assign(s, { on: false })));
      render();
      if (st.mode === 'harmonize') harmonize();
    }

    function swatchEl(s, onToggle) {
      const picker = h('input', { type: 'color', value: s.hex, title: 'Adjust color' });
      const c = h('div', { class: 'c', style: { background: s.hex } });
      picker.addEventListener('input', () => {
        s.hex = picker.value;
        c.style.background = s.hex;
        if (st.mode === 'harmonize') harmonize();
      });
      const el = h('div', { class: 'ex-swatch' + (s.on ? ' on' : '') }, [c, picker, h('div', { text: s.weight ? Math.round(s.weight * 100) + '%' : s.hex })]);
      c.addEventListener('click', () => {
        s.on = !s.on;
        el.classList.toggle('on', s.on);
        if (onToggle) onToggle();
      });
      return el;
    }

    function render() {
      swDom.innerHTML = '';
      compDom.innerHTML = '';
      st.swatches.forEach((s) => (s.kind === 'dominant' ? swDom : compDom).appendChild(swatchEl(s, () => st.mode === 'harmonize' && harmonize())));
      if (!st.swatches.some((s) => s.kind === 'complement')) compDom.appendChild(h('span', { class: 'hint', text: '—' }));
    }

    function harmonize() {
      const chosen = st.swatches.filter((s) => s.on);
      const src = chosen.length ? chosen : st.swatches;
      if (!src.length) return;
      const pal = GS.app.store.comp.palette;
      const count = Math.max(3, Math.min(GS.MAX_STOPS, chosen.length || GS.app.store.comp.gradient.stops.length));
      st.harmonized = GS.extract.harmonize(src, { count, style: pal.style, seed: st.seed });
      harmDom.innerHTML = '';
      st.harmonized.forEach((hex, i) => {
        const picker = h('input', { type: 'color', value: hex });
        const c = h('div', { class: 'c', style: { background: hex } });
        picker.addEventListener('input', () => {
          st.harmonized[i] = picker.value;
          c.style.background = picker.value;
        });
        harmDom.appendChild(h('div', { class: 'ex-swatch on' }, [c, picker, h('div', { text: hex })]));
      });
    }

    current = { load };
    if (blob) load(blob);
  }

  GS.extractDialog = { open, isOpen: () => !!current };
})(window.GS = window.GS || {});
