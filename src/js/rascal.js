/* Rascal display mode. Parsing and completeness checks belong to the runtime. */
(() => {
  'use strict';
  const keywords = new Set(('module import extend public private default test data alias annotation tag keyword syntax lexical layout start keyword empty if else for while do switch case visit break continue return fail insert append try catch finally throw assert solve all any in notin is has it when').split(' '));
  const types = new Set('int real rat num bool str loc datetime value void list set map tuple rel lrel node type'.split(' '));
  function tagText(stream, state) {
    while (!stream.eol()) {
      const c=stream.next();
      if(c==='\\' && (stream.peek()==='{' || stream.peek()==='}')) {stream.next();continue;}
      if(c==='{')state.tagDepth++;
      if(c==='}' && --state.tagDepth===0)break;
    }
    return 'comment';
  }
  CodeMirror.defineMode('rascal', () => ({
    startState: () => ({ block: false, quote: null, tagDepth:0, tagPending:false }),
    token(stream, state) {
      if(state.tagDepth)return tagText(stream,state);
      if (state.block) {
        while (!stream.eol()) { if (stream.match('*/')) { state.block = false; break; } stream.next(); }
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
      if(stream.match(/^@\s*\\?[A-Za-z_][A-Za-z0-9_-]*/)) {state.tagPending=true;return 'meta';}
      if (stream.match('//')) { stream.skipToEnd(); return 'comment'; }
      if (stream.match('/*')) { state.block = true; return 'comment'; }
      if(state.tagPending) {
        state.tagPending=false;
        if(stream.eat('{')) {state.tagDepth=1;return tagText(stream,state);}
      }
      if (stream.match(/^["'`]/)) { state.quote = stream.current(); return 'string'; }
      if (stream.match(/^\|[^|]*\|/)) return 'string-2';
      if (stream.match(/^\$[^$]*\$/)) return 'number';
      if (stream.match(/^(?:0[xX][\da-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?r?)/)) return 'number';
      if (stream.match(/^\\?[\p{L}_][\p{L}\p{N}_]*/u)) {
        const word = stream.current();
        return keywords.has(word) ? 'keyword' : types.has(word) ? 'type' : /^(true|false)$/.test(word) ? 'atom' : 'variable';
      }
      if (stream.match(/^[+*/%=!<>:&?~^.-]+/)) return 'operator';
      stream.next(); return null;
    },
    blockCommentStart: '/*', blockCommentEnd: '*/', lineComment: '//',
  }));
  CodeMirror.defineMIME('text/x-rascal', 'rascal');
  CodeMirror.registerHelper('hint', 'rascal', (cm) => {
    const cursor = cm.getCursor(), token = cm.getTokenAt(cursor);
    const prefix = /^[\w]+$/.test(token.string) ? token.string.slice(0, cursor.ch - token.start) : '';
    return { list: [...keywords, ...types, 'true', 'false'].filter(w => w.startsWith(prefix)).sort(), from: CodeMirror.Pos(cursor.line, cursor.ch - prefix.length), to: cursor };
  });
})();
