/* App state: the composition, the selection, undo/redo history and local persistence. */
(function (GS) {
  'use strict';
  const KEYS = { session: 'gradient-studio.session', presets: 'gradient-studio.presets', prefs: 'gradient-studio.prefs' };
  const HISTORY_LIMIT = 200;

  function readJSON(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v ? JSON.parse(v) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      /* storage full or unavailable: the app keeps working without persistence */
    }
  }

  class Store {
    constructor(comp) {
      this.comp = GS.state.normalize(comp);
      this.sel = { kind: this.comp.splatters.length ? 'splatter' : 'gradient', id: this.comp.splatters.length ? this.comp.splatters[this.comp.splatters.length - 1].id : null };
      this.selStop = this.comp.gradient.stops[0].id;
      this.listeners = [];
      this.stack = [JSON.stringify(this.comp)];
      this.index = 0;
      this.timer = null;
      this.saveTimer = null;
    }

    on(fn) {
      this.listeners.push(fn);
    }

    emit(info) {
      const i = info || {};
      this.listeners.forEach((fn) => fn(i));
    }

    /* Mutate the composition. History is committed after a short idle period (or
       explicitly via commit() at the end of a drag), so a slider drag is one undo step. */
    update(fn, opts) {
      const o = opts || {};
      fn(this.comp);
      this.validateSelection();
      this.emit(o);
      if (o.immediate) {
        this.commit();
      } else if (!o.noHistory) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.commit(), 450);
      }
      this.persistSoon();
    }

    commit() {
      clearTimeout(this.timer);
      this.timer = null;
      const s = JSON.stringify(this.comp);
      if (s === this.stack[this.index]) return;
      this.stack = this.stack.slice(0, this.index + 1);
      this.stack.push(s);
      if (this.stack.length > HISTORY_LIMIT) this.stack.shift();
      this.index = this.stack.length - 1;
      this.emit({ history: true });
    }

    canUndo() {
      return this.index > 0 || this.timer !== null;
    }
    canRedo() {
      return this.index < this.stack.length - 1;
    }

    undo() {
      this.commit();
      if (this.index === 0) return;
      this.index--;
      this.restore();
    }

    redo() {
      this.commit();
      if (!this.canRedo()) return;
      this.index++;
      this.restore();
    }

    restore() {
      this.comp = JSON.parse(this.stack[this.index]);
      this.validateSelection();
      this.emit({ full: true, history: true });
      this.persistSoon();
    }

    /* Replace the whole composition (preset load, reset, batch pick). Undoable. */
    load(comp, keepCanvas) {
      this.commit();
      const next = GS.state.normalize(comp);
      if (keepCanvas) next.canvas = Object.assign({}, this.comp.canvas);
      this.comp = next;
      this.validateSelection();
      this.emit({ full: true });
      this.commit();
      this.persistSoon();
    }

    select(kind, id) {
      this.sel = { kind, id: id || null };
      this.validateSelection();
      this.emit({ selection: true });
    }

    selectStop(id) {
      this.selStop = id;
      this.emit({ selection: true });
    }

    selectedSplatter() {
      return this.sel.kind === 'splatter' ? this.comp.splatters.find((s) => s.id === this.sel.id) || null : null;
    }

    selectedStop() {
      return this.comp.gradient.stops.find((s) => s.id === this.selStop) || null;
    }

    validateSelection() {
      if (this.sel.kind === 'splatter' && !this.comp.splatters.some((s) => s.id === this.sel.id)) this.sel = { kind: 'gradient', id: null };
      if (!this.comp.gradient.stops.some((s) => s.id === this.selStop)) this.selStop = this.comp.gradient.stops[0].id;
    }

    persistSoon() {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => writeJSON(KEYS.session, this.comp), 600);
    }
  }

  GS.storage = {
    KEYS, readJSON, writeJSON,
    session: () => readJSON(KEYS.session, null),
    presets: () => readJSON(KEYS.presets, []),
    savePresets: (list) => writeJSON(KEYS.presets, list),
    prefs: () => readJSON(KEYS.prefs, {}),
    savePrefs: (p) => writeJSON(KEYS.prefs, Object.assign(readJSON(KEYS.prefs, {}), p)),
  };
  GS.Store = Store;
})(window.GS = window.GS || {});
