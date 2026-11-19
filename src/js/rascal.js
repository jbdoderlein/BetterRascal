/* Rascal display tokens. The runtime parses and validates executable source. */
(() => {
  'use strict';
  const keywords = new Set('module import extend public private default test data alias annotation tag keyword syntax lexical layout start empty if else for while do switch case visit break continue return fail insert append try catch finally throw assert solve all any in notin is has it when'.split(' '));
  const types = new Set('int real rat num bool str loc datetime value void list set map tuple rel lrel node type'.split(' '));
  const completions = [
    ...[...keywords].map(label => ({label, type: 'keyword'})),
    ...[...types].map(label => ({label, type: 'type'})),
    {label: 'true', type: 'constant'}, {label: 'false', type: 'constant'},
  ].sort((a, b) => a.label.localeCompare(b.label));

  function tagText(stream, state) {
    while (!stream.eol()) {
      const c = stream.next();
      if (c === '\\' && (stream.peek() === '{' || stream.peek() === '}')) { stream.next(); continue; }
      if (c === '{') state.tagDepth++;
      if (c === '}' && --state.tagDepth === 0) break;
    }
    return 'comment';
  }

  const parser = {
    name: 'rascal',
    startState: () => ({block: false, quote: null, tagDepth: 0, tagPending: false}),
    token(stream, state) {
      if (state.tagDepth) return tagText(stream, state);
      if (state.block) {
        while (!stream.eol()) {
          if (stream.match('*/')) { state.block = false; break; }
          stream.next();
        }
        return 'comment';
      }
      if (state.quote) {
        let escaped = false, c;
        while ((c = stream.next()) != null) {
          if (c === state.quote && !escaped) { state.quote = null; break; }
          escaped = c === '\\' && !escaped;
        }
        return 'string';
      }
      if (stream.eatSpace()) return null;
      if (stream.match(/^@\s*\\?[A-Za-z_][A-Za-z0-9_-]*/)) { state.tagPending = true; return 'meta'; }
      if (stream.match('//')) { stream.skipToEnd(); return 'comment'; }
      if (stream.match('/*')) { state.block = true; return 'comment'; }
      if (state.tagPending) {
        state.tagPending = false;
        if (stream.eat('{')) { state.tagDepth = 1; return tagText(stream, state); }
      }
      if (stream.match(/^["'`]/)) { state.quote = stream.current(); return 'string'; }
      if (stream.match(/^\|[^|]*\|/)) return 'string';
      if (stream.match(/^\$[^$]*\$/)) return 'number';
      if (stream.match(/^(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?r?)/)) return 'number';
      if (stream.match(/^\\?[\p{L}_][\p{L}\p{N}_]*/u)) {
        const word = stream.current();
        return keywords.has(word) ? 'keyword' : types.has(word) ? 'typeName' : /^(true|false)$/.test(word) ? 'atom' : 'variableName';
      }
      if (stream.match(/^[+*/%=!<>:&?~^.-]+/)) return 'operator';
      stream.next();
      return null;
    },
    languageData: {commentTokens: {block: {open: '/*', close: '*/'}, line: '//'}},
  };

  // Use the same tokens for header metadata and syntax highlighting.
  function* tokens(text) {
    const state = parser.startState();
    for (const line of text.split('\n')) {
      const stream = new CM.StringStream(line, 2);
      while (!stream.eol()) {
        stream.start = stream.pos;
        const style = parser.token(stream, state);
        const text = stream.current();
        if (style !== 'comment' && style !== 'meta' && text.trim()) yield {text, style};
      }
    }
  }

  function getModuleName(text) {
    const input = tokens(text);
    const first = input.next().value;
    if (first?.text !== 'module' || first.style !== 'keyword') return null;
    const parts = [];
    let expectName = true;
    for (const token of input) {
      if (expectName) {
        if (!/^\\?[A-Za-z_][A-Za-z0-9_]*$/.test(token.text)) return null;
        parts.push(token.text.replace(/^\\/, ''));
        expectName = false;
      } else if (token.text === '::') expectName = true;
      else break;
    }
    return parts.length && !expectName ? parts.join('::') : null;
  }

  const language = CM.StreamLanguage.define(parser);
  function complete(context) {
    const token = CM.syntaxTree(context.state).resolveInner(context.pos, -1);
    if (/comment|string|meta/i.test(token.name)) return null;
    const word = context.matchBefore(/[\p{L}\p{N}_]*/u);
    if (!word || (!context.explicit && word.from === word.to)) return null;
    return {from: word.from, options: completions, validFor: /^[\p{L}\p{N}_]*$/u};
  }

  window.RascalLanguage = {parser, language, complete, getModuleName};
})();
