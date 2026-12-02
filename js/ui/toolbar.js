/* Top toolbar: canvas size, history, randomization, presets, batch and export. */
(function (GS) {
  'use strict';
  const { h, button } = GS.ui;

  class Toolbar {
    constructor(store, root) {
      this.store = store;
      this.root = root;
      this.build();
      store.on(() => this.sync());
      this.sync();
    }

    build() {
      const app = GS.app;
      const brand = h('div', { class: 'brand', html: GS.icons.brand + '<span>Gradient Studio</span>' });

      this.size = h('select', { title: 'Canvas size' });
      this.size.addEventListener('change', async () => {
        const v = this.size.value;
        if (v === 'custom') {
          const c = this.store.comp.canvas;
          const res = await GS.dialogs.customSize(c.width, c.height);
          if (res) app.setSize(res.w, res.h);
          else this.sync();
          return;
        }
        const [w, hh] = v.split('x').map(Number);
        app.setSize(w, hh);
      });

      this.undoBtn = button('', () => this.store.undo(), { icon: 'undo', cls: 'icon', title: 'Undo (Ctrl+Z)' });
      this.redoBtn = button('', () => this.store.redo(), { icon: 'redo', cls: 'icon', title: 'Redo (Ctrl+Shift+Z)' });

      const rAll = button('Randomize', () => app.randomizeAll(), { icon: 'dice', title: 'New palette and new layout (Shift+R)' });
      const rPal = button('Palette', () => app.randomizePalette(), { icon: 'palette', title: 'New colors, same layout (P)' });
      const rComp = button('Layout', () => app.randomizeComposition(), { icon: 'shuffle', title: 'New arrangement, same colors (R)' });

      const presets = button('Presets', () => this.presetMenu(presets), { icon: 'star', title: 'Built-in and saved presets' });
      const help = button('', () => GS.dialogs.shortcuts(), { icon: 'keyboard', cls: 'icon', title: 'Keyboard shortcuts (?)' });
      const batch = button('Batch', () => GS.exportDialog.batch(), { icon: 'grid', title: 'Generate and export variations (Ctrl+B)' });
      const exp = button('Export', () => GS.exportDialog.open(), { icon: 'download', cls: 'primary', title: 'Export images (Ctrl+E)' });

      const sep = () => h('div', { class: 'sep' });
      [brand, h('div', { class: 'group' }, [this.size]), sep(), h('div', { class: 'group' }, [this.undoBtn, this.redoBtn]), sep(),
        h('div', { class: 'group' }, [rAll, rPal, rComp]), sep(), presets, h('div', { class: 'spacer' }), help, batch, exp]
        .forEach((el) => this.root.appendChild(el));
    }

    sync() {
      const c = this.store.comp.canvas;
      const key = c.width + 'x' + c.height;
      const opts = GS.state.SIZES.map((s) => [s.w + 'x' + s.h, s.label]);
      if (!opts.some(([k]) => k === key)) opts.push([key, `${c.width} × ${c.height} (custom)`]);
      opts.push(['custom', 'Custom size…']);
      const sig = opts.map((o) => o[0]).join(',');
      if (this.size.dataset.sig !== sig) {
        this.size.innerHTML = '';
        opts.forEach(([v, l]) => this.size.appendChild(h('option', { value: v, text: l })));
        this.size.dataset.sig = sig;
      }
      this.size.value = key;
      this.undoBtn.disabled = !this.store.canUndo();
      this.redoBtn.disabled = !this.store.canRedo();
    }

    presetMenu(anchor) {
      const app = GS.app;
      const saved = GS.storage.presets();
      const items = [{ title: 'Built-in' }].concat(
        GS.randomize.BUILTIN.map((p) => ({ label: p.name, onClick: () => app.loadPreset(p.comp, p.name) }))
      );
      if (saved.length) {
        items.push({ title: 'Saved' });
        saved.forEach((p) => items.push({ label: p.name, onClick: () => app.loadPreset(p.comp, p.name) }));
      }
      items.push('div');
      items.push({ label: 'Save current as preset…', key: 'Ctrl+S', onClick: () => app.savePreset() });
      if (saved.length) items.push({ label: 'Manage saved presets…', onClick: () => this.managePresets() });
      items.push({ label: 'Open composition JSON…', key: 'Ctrl+O', onClick: () => app.openJSON() });
      items.push({ label: 'Save composition JSON…', onClick: () => app.saveJSON() });
      items.push('div');
      items.push({ label: 'Reset composition', danger: true, onClick: () => app.resetAll() });
      GS.ui.menu(anchor, items);
    }

    managePresets() {
      const list = h('div', { class: 'layers' });
      const render = () => {
        list.innerHTML = '';
        const saved = GS.storage.presets();
        if (!saved.length) list.appendChild(h('p', { class: 'hint', text: 'No saved presets.' }));
        saved.forEach((p, i) => {
          const del = h('button', { class: 'ibtn', html: GS.icons.trash, title: 'Delete' });
          const dl = h('button', { class: 'ibtn', html: GS.icons.download, title: 'Download as JSON' });
          del.addEventListener('click', () => {
            const next = GS.storage.presets();
            next.splice(i, 1);
            GS.storage.savePresets(next);
            render();
          });
          dl.addEventListener('click', () => GS.exporter.download(new Blob([JSON.stringify(p.comp, null, 2)], { type: 'application/json' }), p.name.replace(/[^a-z0-9_\-]+/gi, '_') + '.json'));
          list.appendChild(h('div', { class: 'layer' }, [h('span', { class: 'name', text: p.name }), dl, del]));
        });
      };
      render();
      GS.dialogs.modal('Saved presets', list);
    }
  }

  GS.Toolbar = Toolbar;
})(window.GS = window.GS || {});
