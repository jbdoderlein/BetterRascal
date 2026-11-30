/*
 * Rascal editor for CodeMirror 6.
 * Theme and editor features adapted from BetterOCaml editor_cm6.js, Apache-2.0.
 * Reference: 2944851942197656ec80dc22a325b1793a0399d9.
 * See licenses/CodeMirror6-NOTICE.txt.
 */
(() => {
  'use strict';
  const theme = CM.EditorView.theme({
    '&': {height: '100%', backgroundColor: 'var(--editor-bg-color)', color: 'var(--code-text-color)'},
    '.cm-scroller': {overflow: 'auto'},
    '.cm-gutters': {backgroundColor: 'var(--editor-gutter-bg-color)', color: 'var(--editor-gutter-text-color)', border: 'none'},
    '.cm-content': {caretColor: 'var(--editor-cursor-color)'},
    '.cm-cursor, .cm-dropCursor': {borderLeftColor: 'var(--editor-cursor-color)'},
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {backgroundColor: 'var(--editor-selection-bg-color)'},
    '.cm-selectionMatch': {backgroundColor: 'var(--editor-code-highlight-color)'},
    '&.cm-focused .cm-matchingBracket': {backgroundColor: 'transparent', outline: '1px solid var(--code-brackets)'},
    '.cm-tooltip': {backgroundColor: 'var(--help-bg-color)', color: 'var(--ui-text-color)', border: '1px solid var(--help-margin-color)'},
    '.cm-tooltip.rascal-type-hover': {padding: '4px 8px', fontFamily: 'monospace', whiteSpace: 'pre-wrap'},
    '.cm-tooltip.cm-tooltip-autocomplete': {backgroundColor: 'var(--toplevel-bg-color)', border: 'none', fontSize: 'var(--hint-font-size)'},
    '.cm-tooltip-autocomplete > ul > li': {color: 'var(--code-text-color)'},
    '.cm-tooltip-autocomplete > ul > li[aria-selected]': {backgroundColor: 'var(--editor-selection-bg-color)', color: 'var(--code-text-color)'},
    '.cm-panels': {backgroundColor: 'var(--nav-bg-color)', color: 'var(--ui-text-color)'},
    '.cm-searchMatch': {backgroundColor: 'var(--editor-code-highlight-color)', outline: '1px solid var(--code-constant)'},
  });
  const highlight = CM.HighlightStyle.define([
    {tag: CM.tags.keyword, color: 'var(--code-keyword)'},
    {tag: CM.tags.operator, color: 'var(--code-operator)'},
    {tag: CM.tags.typeName, color: 'var(--code-variable)'},
    {tag: CM.tags.variableName, color: 'var(--code-variable)'},
    {tag: CM.tags.atom, color: 'var(--code-atom)'},
    {tag: CM.tags.number, color: 'var(--code-number)'},
    {tag: CM.tags.string, color: 'var(--code-string)'},
    {tag: CM.tags.comment, color: 'var(--code-comment)'},
    {tag: CM.tags.meta, color: 'var(--code-meta)'},
  ]);

  function insertSoftTab(view) {
    const selection = view.state.selection.main;
    if (!selection.empty) return CM.indentMore(view);
    const line = view.state.doc.lineAt(selection.head);
    const spaces = 2 - ((selection.head - line.from) % 2);
    view.dispatch(view.state.update(view.state.replaceSelection(' '.repeat(spaces)), {scrollIntoView: true, userEvent: 'input'}));
    return true;
  }
  function deleteSoftTab(view) {
    const selection = view.state.selection.main;
    if (!selection.empty || view.state.selection.ranges.length > 1) return false;
    const line = view.state.doc.lineAt(selection.head);
    if (selection.head - line.from < 2 || view.state.sliceDoc(selection.head - 2, selection.head) !== '  ') return false;
    view.dispatch({changes: {from: selection.head - 2, to: selection.head}, userEvent: 'delete.backward'});
    return true;
  }

  class RascalEditor {
    constructor(parent, {value = '', label = 'Rascal code editor', autocomplete = false, onChange, onSubmit, onSave, onDefinition} = {}) {
      this._label = new CM.Compartment();
      this._completion = new CM.Compartment();
      this._diagnostics = '[]';
      this._types = [];
      this._typeSignature = '[]';
      const run = callback => () => { callback?.(this); return true; };
      this.view = new CM.EditorView({
        parent,
        state: CM.EditorState.create({
          doc: value,
          extensions: [
            CM.lineNumbers(), CM.highlightSpecialChars(), CM.history(), CM.drawSelection(), CM.dropCursor(),
            CM.EditorState.allowMultipleSelections.of(true), CM.indentOnInput(), CM.bracketMatching(), CM.closeBrackets(),
            CM.highlightSelectionMatches(), CM.indentUnit.of('  '), CM.EditorState.tabSize.of(2),
            RascalLanguage.language, CM.syntaxHighlighting(highlight), theme,
            CM.hoverTooltip((_, position, side) => this._typeTooltip(position, side), {hideOnChange: true}),
            CM.Prec.highest(CM.EditorView.domEventHandlers({
              mousedown(event, view) {
                if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false;
                const hit = view.posAndSideAtCoords({x: event.clientX, y: event.clientY});
                return hit ? Boolean(onDefinition?.(hit.pos, hit.assoc)) : false;
              },
            })),
            this._completion.of(this._autocompletion(autocomplete)),
            this._label.of(CM.EditorView.contentAttributes.of({'aria-label': label})),
            CM.Prec.highest(CM.keymap.of([
              {key: 'Mod-Enter', run: run(onSubmit)},
              {key: 'Mod-s', run: run(onSave)},
              {key: 'Ctrl-Space', run: CM.startCompletion},
              {key: 'Mod-Space', run: CM.startCompletion},
              {key: 'Alt-f', run: CM.openSearchPanel},
              {key: 'Alt-g', run: CM.gotoLine},
              {key: 'Tab', run: insertSoftTab, shift: CM.indentLess},
              {key: 'Backspace', run: deleteSoftTab},
            ])),
            CM.keymap.of([...CM.closeBracketsKeymap, ...CM.defaultKeymap, ...CM.searchKeymap, ...CM.historyKeymap, ...CM.completionKeymap]),
            CM.EditorView.updateListener.of(update => { if (update.docChanged) onChange?.(this); }),
          ],
        }),
      });
    }

    _autocompletion(enabled) {
      return CM.autocompletion({override: [RascalLanguage.complete], activateOnTyping: Boolean(enabled), activateOnTypingDelay: 200});
    }
    getValue() { return this.view.state.doc.toString(); }
    // Replace the document as an undoable edit. Preserve label and completion configuration.
    setValue(text) { this.view.dispatch({changes: {from: 0, to: this.view.state.doc.length, insert: text}}); }
    getModuleName() { return RascalLanguage.getModuleName(this.getValue()); }
    setLabel(label) { this.view.dispatch({effects: this._label.reconfigure(CM.EditorView.contentAttributes.of({'aria-label': label}))}); }
    setAutocomplete(enabled) { this.view.dispatch({effects: this._completion.reconfigure(this._autocompletion(enabled))}); }
    setDiagnostics(diagnostics) {
      const signature = JSON.stringify(diagnostics);
      if (signature === this._diagnostics) return;
      this.view.dispatch(CM.setDiagnostics(this.view.state, diagnostics));
      this._diagnostics = signature;
    }
    setTypes(types) {
      const signature = JSON.stringify(types);
      if (signature === this._typeSignature) return;
      this._typeSignature = signature;
      this._types = types;
      this.view.dispatch({effects: CM.closeHoverTooltips});
    }
    _typeTooltip(position, side) {
      let closest;
      for (const range of this._types) {
        if (position < range.from || position > range.to ||
            (position === range.from && side < 0) || (position === range.to && side > 0)) continue;
        if (!closest || range.to - range.from < closest.to - closest.from) closest = range;
      }
      if (!closest) return null;
      return {
        pos: closest.from, end: closest.to, above: true,
        create() {
          const dom = document.createElement('div');
          dom.className = 'rascal-type-hover';
          dom.textContent = closest.type;
          return {dom};
        },
      };
    }
    requestMeasure() { this.view.requestMeasure(); }
    focus() { this.view.focus(); }
    hasFocus() { return this.view.hasFocus; }
    hasSelection() { return this.view.state.selection.ranges.some(range => !range.empty); }
    destroy() { this.view.destroy(); }
  }

  window.RascalEditor = RascalEditor;
})();
