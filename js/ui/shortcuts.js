/* Keyboard shortcuts. Ignored while typing in a text field or when a dialog is open. */
(function (GS) {
  'use strict';

  function isTyping(el) {
    if (!el) return false;
    if (el.isContentEditable || el.tagName === 'TEXTAREA') return true;
    return el.tagName === 'INPUT' && !['range', 'checkbox', 'color', 'button'].includes(el.type);
  }

  function install() {
    document.addEventListener('keydown', (e) => {
      const app = GS.app;
      const store = app.store;
      if (document.querySelector('.modal-back')) return;
      if (isTyping(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const onWidget = e.target && ['INPUT', 'SELECT'].includes(e.target.tagName);
      const handled = () => {
        e.preventDefault();
        e.stopPropagation();
      };

      if (mod) {
        if (k === 'z' && !e.shiftKey) return handled(), store.undo();
        if ((k === 'z' && e.shiftKey) || k === 'y') return handled(), store.redo();
        if (k === 'e') return handled(), GS.exportDialog.open();
        if (k === 'b') return handled(), GS.exportDialog.batch();
        if (k === 's') return handled(), app.savePreset();
        if (k === 'o') return handled(), app.openJSON();
        if (k === 'd') return handled(), app.duplicateSplatter();
        return;
      }
      if (e.altKey) return;

      if (k === 'arrowleft' || k === 'arrowright' || k === 'arrowup' || k === 'arrowdown') {
        if (onWidget) return;
        const sp = store.selectedSplatter();
        if (!sp) return;
        handled();
        const step = (e.shiftKey ? 10 : 1) / Math.max(store.comp.canvas.width, store.comp.canvas.height) * 4;
        const dx = k === 'arrowleft' ? -step : k === 'arrowright' ? step : 0;
        const dy = k === 'arrowup' ? -step : k === 'arrowdown' ? step : 0;
        return store.update((c) => {
          const s = c.splatters.find((x) => x.id === sp.id);
          s.x += dx;
          s.y += dy;
        });
      }
      if (onWidget && e.target.tagName === 'SELECT') return;

      switch (e.key) {
        case 'p':
        case 'P':
          return handled(), app.randomizePalette();
        case 'r':
          return handled(), app.randomizeComposition();
        case 'R':
          return handled(), app.randomizeAll();
        case 'n':
        case 'N':
          return handled(), app.addSplatter();
        case 'Delete':
        case 'Backspace':
          return handled(), app.deleteSplatter();
        case 'h':
        case 'H': {
          const sp = store.selectedSplatter();
          if (sp) store.update((c) => (c.splatters.find((s) => s.id === sp.id).visible = !sp.visible), { immediate: true });
          return handled();
        }
        case 'g':
        case 'G':
          return handled(), store.update((c) => (c.grain.enabled = !c.grain.enabled), { immediate: true });
        case 'i':
        case 'I':
          return handled(), GS.extractDialog.open();
        case ']':
          return handled(), app.moveSplatter(1);
        case '[':
          return handled(), app.moveSplatter(-1);
        case 'Escape':
          return handled(), store.select('gradient');
        case '?':
          return handled(), GS.dialogs.shortcuts();
        case 'Tab': {
          handled();
          const order = store.comp.splatters.slice().reverse().map((s) => ['splatter', s.id]).concat([['grain'], ['gradient']]);
          const cur = order.findIndex((o) => o[0] === store.sel.kind && (o[1] || null) === (store.sel.id || null));
          const next = order[(cur + (e.shiftKey ? -1 : 1) + order.length) % order.length];
          return store.select(next[0], next[1]);
        }
        default:
      }
    });
  }

  GS.shortcuts = { install, isTyping };
})(window.GS = window.GS || {});
