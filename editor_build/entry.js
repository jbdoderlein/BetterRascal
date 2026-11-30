// Bundle only the modules used by the Rascal editor.
export {EditorState, Compartment, Prec} from '@codemirror/state';
export {EditorView, keymap, lineNumbers, highlightSpecialChars, drawSelection, dropCursor, hoverTooltip, closeHoverTooltips} from '@codemirror/view';
export {history, historyKeymap, defaultKeymap, indentMore, indentLess} from '@codemirror/commands';
export {StreamLanguage, StringStream, syntaxTree, HighlightStyle, syntaxHighlighting, indentOnInput, bracketMatching, indentUnit} from '@codemirror/language';
export {closeBrackets, closeBracketsKeymap, autocompletion, completionKeymap, startCompletion} from '@codemirror/autocomplete';
export {highlightSelectionMatches, searchKeymap, openSearchPanel, gotoLine} from '@codemirror/search';
export {setDiagnostics} from '@codemirror/lint';
export {tags} from '@lezer/highlight';
