/* BetterRascal. The worker owns the interpreter session. */
(async () => {
  'use strict';
  const finishLoading = window.startLogoLoader();
  if (!crossOriginIsolated) document.getElementById('status').textContent = 'Preparing isolation…';
  try {
    await window.betterRascalIsolation;
  } catch (error) {
    await finishLoading();
    document.getElementById('status').textContent = 'Error';
    document.getElementById('output').textContent = `Runtime error: ${error.message}`;
    return;
  }
  const $ = id => document.getElementById(id);
  const editors = window.editors = {};
  const files = new Map();
  let active = null, fileId = 0, saveTarget = null;
  window.current_editor = () => active;
  const command = $('userinput'), transcript = $('output'), terminal = $('toplevel-container');
  const history = [];
  let historyIndex = 0, draft = '', worker = null, ready = false, pending = null;
  let nextId = 0, interrupting = false, commandRevision = 0;
  let preview = null, previewRevision = 0;
  let checker = null;
  let checkSequence = 0;
  const runtimeModules = import('../runtime/index.js');
  const libraryRoots = fetch(new URL('libraries.json', document.baseURI)).then(async response => {
    if (!response.ok) throw new Error(`Cannot load libraries.json: HTTP ${response.status}.`);
    const libraries = await response.json();
    const roots = {moduleRoots: [], projectRoots: {}, assetRoots: {}};
    for (const library of libraries) {
      const base = new URL(`libraries/${library.name}/`, document.baseURI);
      roots.moduleRoots.push(new URL(library.moduleRoot, base).href);
      for (const field of ['projectRoots', 'assetRoots']) {
        for (const [name, path] of Object.entries(library[field])) roots[field][name] = new URL(path, base).href;
      }
    }
    return roots;
  });
  // Keep startup failures available for Reset without an unhandled rejection.
  runtimeModules.catch(() => {});
  libraryRoots.catch(() => {});
  const read = (key, fallback) => {
    try { return localStorage.getItem(`betterrascal-${key}`) ?? fallback; } catch { return fallback; }
  };
  const write = (key, value) => { try { localStorage.setItem(`betterrascal-${key}`, value); } catch { /* Settings can remain in memory. */ } };
  const storedFiles = new Map();
  let restoredActive = null;
  try {
    const workspace = JSON.parse(read('workspace', 'null'));
    if (workspace && Array.isArray(workspace.files)) {
      for (const file of workspace.files) {
        if (typeof file.key === 'string' && typeof file.name === 'string' && typeof file.code === 'string') storedFiles.set(file.key, file);
      }
      restoredActive = workspace.active;
    }
  } catch { /* Invalid saved data must not prevent the editor from starting. */ }
  function saveInBrowser() {
    const file = files.get(active);
    if (!file) return;
    const code = editors[active].getValue();
    const saved = {key:file.key, name:file.name, code};
    const next = new Map(storedFiles); next.set(file.key, saved);
    try {
      localStorage.setItem('betterrascal-workspace', JSON.stringify({files:[...next.values()], active:file.key}));
      storedFiles.set(file.key, saved); file.savedCode = code; label(file);
    } catch (error) {
      text(transcript, 'diagnostic', `Cannot save in browser storage: ${error.message}`); scroll();
      return;
    }
    if (checker) checkSaved(file, code);
  }

  function checkSaved(file, code) {
    const name = RascalLanguage.getModuleName(code) || 'EditorModule';
    const sources = new Map();
    for (const saved of storedFiles.values()) {
      const module = RascalLanguage.getModuleName(saved.code);
      if (module) sources.set(module, saved.code);
    }
    sources.set(name, code);
    const job = {name, code, sources, phase: 'queued', sequence: ++checkSequence};
    file.check = job;
    refreshChecker();
    checker.enqueue(file.id, job);
  }

  function checkedModule(source) {
    return source.replace(/^\/src\//, '').replace(/\.rsc$/, '').replaceAll('/', '::');
  }

  function checkedRange(file, check, span, {byName, buffers, offsets}) {
    const name = checkedModule(span.source);
    const target = name === check.name ? file : byName.get(name);
    const source = check.sources.get(name);
    if (!target || source !== buffers.get(target.id)) return null;
    if (!offsets.has(target.id)) {
      const positions = [0];
      let position = 0;
      for (const character of source) {
        position += character.length;
        positions.push(position);
      }
      offsets.set(target.id, positions);
    }
    const positions = offsets.get(target.id);
    const from = positions[span.offset];
    const to = positions[span.offset + span.length];
    if (from === undefined || to === undefined || to < from) return null;
    return {target, from, to};
  }

  function refreshEditorChecks(lookup) {
    const pending = new Map([...files.keys()].map(id => [id, {
      diagnostics: new Map(), types: [], sequence: 0,
      definitions: new Map(), definitionSequence: 0,
    }]));
    if (checker) {
      for (const owner of files.values()) {
        const check = owner.check;
        if (check?.phase !== 'done' || check.code !== lookup.buffers.get(owner.id)) continue;
        for (const diagnostic of check.diagnostics) {
          const range = checkedRange(owner, check, diagnostic, lookup);
          if (!range) continue;
          const {target, from, to} = range;
          const {severity, message} = diagnostic;
          const mark = {from, to, severity, message};
          pending.get(target.id).diagnostics.set(JSON.stringify(mark), mark);
        }
        for (const type of check.types) {
          const range = checkedRange(owner, check, type, lookup);
          if (!range || range.from === range.to) continue;
          const {target, from, to} = range;
          const update = pending.get(target.id);
          if (check.sequence < update.sequence) continue;
          if (check.sequence > update.sequence) {
            update.types = [];
            update.sequence = check.sequence;
          }
          update.types.push({from, to, type: type.type});
        }
        for (const definition of check.definitions) {
          const origin = checkedRange(owner, check, definition, lookup);
          if (!origin || origin.from === origin.to) continue;
          const update = pending.get(origin.target.id);
          if (check.sequence < update.definitionSequence) continue;
          if (check.sequence > update.definitionSequence) {
            update.definitions.clear();
            update.definitionSequence = check.sequence;
          }
          const destination = checkedRange(owner, check, definition.target, lookup);
          if (!destination) continue;
          const {from, to} = origin;
          const key = `${from}:${to}`;
          if (!update.definitions.has(key)) update.definitions.set(key, {from, to, targets: new Map()});
          update.definitions.get(key).targets.set(
            `${destination.target.id}:${destination.from}:${destination.to}`, destination);
        }
      }
    }
    for (const [id, {diagnostics, types, definitions}] of pending) {
      editors[id].setDiagnostics([...diagnostics.values()]);
      editors[id].setTypes(types);
      files.get(id).definitions = definitions;
    }
  }

  function selectSource({target, from, to}) {
    activate(target.id);
    editors[target.id].view.dispatch({selection: {anchor: from, head: to}, scrollIntoView: true});
  }

  function goToDefinition(file, position, side) {
    let closest;
    for (const range of file.definitions.values()) {
      if (position < range.from || position > range.to ||
          (position === range.from && side < 0) || (position === range.to && side > 0)) continue;
      if (!closest || range.to - range.from < closest.to - closest.from) closest = range;
    }
    if (!closest) return false;
    const targets = [...closest.targets.values()];
    if (targets.length === 1) {
      selectSource(targets[0]);
    } else {
      const dialog = $('definition-dialog');
      const choices = $('definition-choices');
      choices.replaceChildren();
      targets.sort((a, b) => a.target.name.localeCompare(b.target.name) || a.from - b.from);
      for (const destination of targets) {
        const {target, from} = destination;
        const line = editors[target.id].view.state.doc.lineAt(from);
        const choice = document.createElement('button');
        choice.type = 'button';
        choice.className = 'button';
        choice.textContent = `${target.name}:${line.number}:${from - line.from + 1}`;
        choice.onclick = () => { dialog.close(); selectSource(destination); };
        const row = document.createElement('li');
        row.append(choice);
        choices.append(row);
      }
      dialog.showModal();
    }
    return true;
  }

  function refreshChecker() {
    const buffers = new Map([...files.keys()].map(id => [id, editors[id].getValue()]));
    const byName = new Map([...files.values()].map(file => [RascalLanguage.getModuleName(buffers.get(file.id)), file]));
    const lookup = {byName, buffers, offsets: new Map()};
    refreshEditorChecks(lookup);
    const status = $('checker-status');
    const list = $('checker-diagnostics');
    const file = files.get(active);
    const check = file?.check;
    let message = '';
    let diagnostics = [];
    if (checker && file) {
      if (!check || check.code !== buffers.get(file.id)) message = 'Save to check this module.';
      else if (check.phase === 'loading') message = `Loading checker for ${file.name}…`;
      else if (check.phase === 'checking') message = `Checking ${file.name}…`;
      else if (check.phase === 'queued') message = `Waiting to check ${file.name}…`;
      else if (check.phase === 'failed') message = `Cannot check ${file.name}. ${check.error}`;
      else {
        diagnostics = check.diagnostics;
        const errors = diagnostics.filter(diagnostic => diagnostic.severity === 'error').length;
        message = errors ? `${file.name} · ${errors} ${errors === 1 ? 'error' : 'errors'}` : `${file.name} · No errors`;
      }
    }
    if (status.textContent !== message) status.textContent = message;
    list.replaceChildren();
    list.hidden = diagnostics.length === 0;
    for (const diagnostic of diagnostics) {
      const row = document.createElement('li');
      const name = checkedModule(diagnostic.source);
      const range = checkedRange(file, check, diagnostic, lookup);
      const label = name && name !== check.name ? `${name} · ${diagnostic.message}` : diagnostic.message;
      if (range) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.onclick = () => selectSource(range);
        row.append(button);
      } else row.textContent = label;
      list.append(row);
    }
  }
  const themes = ['material', 'monokai', 'mdn-like', 'pycharm'];
  let theme = read('theme', 'material');
  if (!themes.includes(theme)) theme = 'material';
  let autocomplete = read('autocomplete', 'false') === 'true';
  const help = $('help');
  const saveModal = $('saveas');
  for (const button of document.querySelectorAll('[data-close-dialog]')) {
    button.addEventListener('click', () => $(button.dataset.closeDialog).close());
  }
  for (const dialog of [help, saveModal, $('definition-dialog')]) {
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    });
  }
  function text(parent, className, value) {
    const node = document.createElement('pre');
    node.className = className;
    node.textContent = String(value);
    parent.append(node);
    return node;
  }
  function scroll() { terminal.scrollTop = terminal.scrollHeight; }
  function refreshInput() {
    const lines = command.value.split('\n').length;
    $('prompt').textContent = ['rascal>', ...Array(lines - 1).fill('...>')].join('\n');
    command.style.height = 'auto';
    command.style.height = `${command.scrollHeight}px`;
  }
  function setInput(value) {
    command.value = value;
    commandRevision++;
    command.setSelectionRange(value.length, value.length);
    refreshInput();
  }
  function controls(label) {
    $('status').textContent = label;
    $('reload').disabled = !ready || interrupting || active === null;
    $('reload').querySelector('i').textContent = (pending || worker?.busy) ? 'stop' : 'play_arrow';
    $('reload').title = (pending || worker?.busy) ? 'Interrupt (Ctrl+C)' : 'Reload the complete active module (Ctrl+Enter)';
    $('reload').setAttribute('aria-label', (pending || worker?.busy) ? 'Interrupt' : 'Reload module');
    command.setAttribute('aria-busy', String(!!pending));
  }
  function label(file) {
    const changed = file.loadedCode !== editors[file.id].getValue();
    const state = file.errorCode === editors[file.id].getValue() ? 'error' : changed ? 'edited' : 'loaded';
    file.tab.dataset.state = state;
    file.nameNode.textContent = file.name + (file.savedCode !== editors[file.id].getValue() ? ' *' : '');
    file.tab.title = `${file.source} — ${state}`;
  }
  // Read display metadata from editor tokens. The Rust parser still validates the module.
  function updateModuleName(file) {
    const cm = editors[file.id];
    const moduleName = cm.getModuleName();
    if (!moduleName) return;
    const parts = moduleName.split('::');
    const name = `${parts.at(-1)}.rsc`;
    const uri = `workspace:///${parts.map(encodeURIComponent).join('/')}.rsc`;
    if (file.name !== name || file.source !== uri) {
      file.name = name; file.source = uri; file.loadedCode = null; file.errorCode = null;
      file.tab.querySelector('.close-tab').setAttribute('aria-label', `Close ${name}`);
      cm.setLabel(`Module ${name}`);
    }
  }
  function activate(id) {
    active = id;
    for (const file of files.values()) {
      const selected = file.id === id;
      file.panel.hidden = !selected;
      file.tab.classList.toggle('active', selected);
      file.tab.setAttribute('aria-selected', String(selected));
      file.tab.tabIndex = selected ? 0 : -1;
    }
    files.get(id).tab.scrollIntoView({block:'nearest',inline:'nearest'});
    editors[id].requestMeasure();
    editors[id].focus();
    controls($('status').textContent);
    refreshChecker();
  }
  function uniqueName(name) {
    const names = new Set([...files.values()].map(f => f.name));
    const base = name.replace(/\.rsc$/i, '');
    let candidate = `${base}.rsc`, n = 2;
    while (names.has(candidate)) candidate = `${base}${n++}.rsc`;
    return candidate;
  }
  function source(name) { return `workspace:///${encodeURIComponent(name)}`; }
  function closeFile(id) {
    const file = files.get(id);
    if (editors[id].getValue() !== file.savedCode && !confirm(`Discard unsaved changes to ${file.name}?`)) return;
    checker?.forget(id);
    editors[id].destroy();
    file.item.remove(); file.panel.remove();
    delete editors[id]; files.delete(id);
    if (active === id) {
      if (files.size) activate(files.keys().next().value);
      else createFile('Main.rsc', 'module Main\n\n');
    } else refreshChecker();
  }
  function createFile(name, code, key = crypto.randomUUID()) {
    name = uniqueName(name);
    const id = fileId++, item = document.createElement('li');
    item.className = 'tab'; item.setAttribute('role', 'presentation');
    const tab = document.createElement('a');
    tab.id = `tab-${id}`; tab.href = `#editor-${id}`; tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', `editor-${id}`);
    const nameNode = document.createElement('span');
    const close = document.createElement('span');
    close.className = 'close-tab'; close.textContent = '×'; close.setAttribute('role', 'button'); close.tabIndex = 0; close.setAttribute('aria-label', `Close ${name}`);
    close.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); closeFile(id); });
    close.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); event.stopPropagation(); closeFile(id); } });
    tab.append(nameNode, close); item.append(tab); $('editor-files').append(item);
    const panel = document.createElement('div'); panel.id = `editor-${id}`; panel.className = 'code-box'; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tab.id);
    $('editorCollection').append(panel);
    const file = { id, key, name, source: source(name), nameNode, item, tab, panel, savedCode: code, loadedCode: null, errorCode: null };
    files.set(id, file);
    editors[id] = new RascalEditor(panel, {
      value: code, label: `Module ${name}`, autocomplete,
      onChange: () => { updateModuleName(file); label(file); if (checker) refreshChecker(); },
      onSubmit: () => submit(false, true), onSave: saveInBrowser,
      onDefinition: (position, side) => goToDefinition(file, position, side),
    });
    tab.addEventListener('click', event => { event.preventDefault(); activate(id); });
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
      event.preventDefault();
      const ids = [...files.keys()], index = ids.indexOf(id);
      activate(ids[(index + (event.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length]);
      files.get(active).tab.focus();
    });
    updateModuleName(file); label(file); activate(id); return id;
  }
  function newFile() {
    const name = uniqueName('Untitled.rsc');
    createFile(name, `module ${name.slice(0, -4)}\n\n`);
  }
  function saveAs() {
    saveTarget = active; $('saveas_text').value = files.get(active).name; saveModal.showModal(); $('saveas_text').focus(); $('saveas_text').select();
  }
  $('save-form').addEventListener('submit', event => {
    event.preventDefault();
    const file = files.get(saveTarget);
    if (!file) return;
    const name = $('saveas_text').value.trim();
    if (!name || /[/\\]/.test(name) || !name.endsWith('.rsc')) return;
    if ([...files.values()].some(other => other !== file && other.name === name)) {
      $('saveas_text').setCustomValidity('A tab already uses this file name.'); $('saveas_text').reportValidity(); return;
    }
    const code = editors[file.id].getValue();
    const url = URL.createObjectURL(new Blob([code], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = name; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    saveModal.close();
  });
  $('saveas_text').addEventListener('input', () => $('saveas_text').setCustomValidity(''));
  $('file-upload').addEventListener('change', async event => {
    for (const file of event.target.files) {
      try { createFile(file.name, await file.text()); }
      catch (error) { text(transcript, 'diagnostic', `Cannot open ${file.name}: ${error.message}`); }
    }
    event.target.value = '';
  });
  async function closePreview(message) {
    previewRevision++;
    const old = preview; preview = null;
    if (!old) return;
    if (old.controller) await old.controller.close().catch(() => {});
    else if (old.runtime) await old.runtime.disposePreview(old.handle).catch(() => {});
    old.container.remove();
    if (message) text(old.entry, 'notice', message);
  }
  async function showPreview(entry, metadata) {
    await closePreview('Preview replaced.');
    const revision = ++previewRevision, runtime = worker;
    const container = document.createElement('section'); container.className = 'interactive-content';
    const heading = document.createElement('div'); heading.className = 'interactive-content-heading';
    const title = document.createElement('span'); title.textContent = metadata.title;
    const close = document.createElement('button'); close.type = 'button'; close.className = 'preview-close'; close.textContent = '×'; close.setAttribute('aria-label', 'Close application');
    const surface = document.createElement('div'); surface.className = 'interactive-content-surface';
    heading.append(title, close); container.append(heading, surface); entry.append(container);
    const item = { entry, container, handle: metadata.handle, runtime, controller: null };
    preview = item;
    close.onclick = () => { if (preview === item) void closePreview('Preview closed.'); };
    try {
      const { mountContent } = await runtimeModules;
      const { assetRoots } = await libraryRoots;
      if (revision !== previewRevision || runtime !== worker) return;
      item.controller = await mountContent({ runtime, preview: metadata, target: surface, assetRoots, onError(error) {
        if (preview === item) text(item.entry, 'diagnostic', `Preview error: ${error.message}`);
      } });
      if (revision !== previewRevision || runtime !== worker) await item.controller.close();
    } catch (error) {
      if (revision === previewRevision && runtime === worker) {
        await runtime.disposePreview(metadata.handle).catch(() => {});
        text(entry, 'diagnostic', `Preview error: ${error.message}`);
      }
    }
    scroll();
  }
  function showResult(entry, result) {
    if (result.preview) void showPreview(entry, result.preview);
    if (result.output) text(entry, 'output', result.output);
    if (result.value != null) text(entry, 'value', result.value);
    if (result.display?.mimeType === 'text/html') {
      const frame = document.createElement('iframe'); frame.className = 'content-display'; frame.title = 'Static HTML content'; frame.setAttribute('sandbox', ''); frame.referrerPolicy = 'no-referrer';
      const policy = "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
      frame.srcdoc = `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="${policy}"></head><body>${result.display.content}</body></html>`;
      entry.append(frame);
    } else if (result.display?.mimeType === 'text/plain') text(entry, 'content-text', result.display.content);
    if (result.diagnostic) {
      const d = result.diagnostic;
      let message = `${d.kind}: ${d.message}`;
      if (d.kind === 'Interrupted') message += '\nSession bindings are preserved.';
      if (d.location) {
        const l = d.location;
        message += `\n${l.source}:${l.begin.line}:${l.begin.column}–${l.end.line}:${l.end.column} (offset ${l.offset}, length ${l.length})`;
      }
      text(entry, 'diagnostic', message);
    } else if (!result.output && result.value == null && !result.module) text(entry, 'complete', 'Command completed.');
  }
  function fail(message) {
    const failed = worker; worker = null; ready = false; interrupting = false;
    void closePreview(); failed?.dispose();
    finishLoading();
    text(pending?.entry || transcript, 'diagnostic', `Runtime error: ${message}\nAll session bindings are lost. Select Reset to start a new session.`);
    pending = null;
    for (const file of files.values()) { file.loadedCode = null; file.errorCode = null; label(file); }
    controls('Error'); scroll();
  }
  async function startWorker() {
    const old = worker; worker = null; ready = false; pending = null; interrupting = false;
    void closePreview(); old?.dispose();
    const startup = ++nextId;
    for (const file of files.values()) { file.loadedCode = null; file.errorCode = null; label(file); }
    controls('Loading…');
    if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
      fail('This REPL requires SharedArrayBuffer. Serve with Cross-Origin-Opener-Policy: same-origin and Cross-Origin-Embedder-Policy: require-corp.'); return;
    }
    let current;
    try {
      const { RascalRuntime, wasmURL } = await runtimeModules;
      const { moduleRoots, projectRoots } = await libraryRoots;
      if (startup !== nextId) return;
      current = new RascalRuntime({wasmURL, moduleRoots, projectRoots}); worker = current;
      current.onFatal = error => { if (worker === current) fail(error.message); };
      current.onBusyChange = busy => {
        if (worker !== current) return;
        if (!busy) interrupting = false;
        controls(busy ? 'Running' : 'Ready');
      };
      await current.ready;
      if (worker === current) { ready = true; controls('Ready'); refreshInput(); await finishLoading(); }
    } catch (error) { if (startup === nextId && (!current || worker === current)) fail(error.message); }
  }
  function finishCommand(current, done, result) {
    if (worker !== current || pending !== done) return;
    pending = null; interrupting = false;
    const file = files.get(done.fileId);
    const moduleError = !!result.diagnostic && !result.module && result.diagnostic.kind !== 'IncompleteInput';
    if (file && file.source === done.module.source) {
      if (moduleError) file.errorCode = done.module.code;
      else if (result.module) { file.loadedCode = done.module.code; file.errorCode = null; }
      label(file);
    }
    if (preview && result.module?.reloaded) void closePreview('Preview closed after module reload.');
    else if (preview && moduleError) preview.controller?.freeze('Module reload failed. Fix the source before continuing.');
    else if (preview && !moduleError) preview.controller?.resume();
    if (!done.force && !done.reload && !moduleError && result.diagnostic?.kind === 'IncompleteInput') {
      done.entry.remove();
      if (commandRevision === done.revision) setInput(`${done.code}\n`);
      else text(transcript, 'notice', 'The previous command is incomplete. Recall it with Up. The current draft is preserved.');
      $('input-state').textContent = 'Incomplete input. Continue the command, or press Ctrl+C to discard it.';
    } else {
      showResult(done.entry, result);
      if (commandRevision === done.revision && !done.reload) setInput('');
      $('input-state').textContent = '';
    }
    controls(current.busy ? 'Running' : 'Ready'); scroll();
  }
  function submit(force = false, reload = false) {
    if (!ready || pending || active === null || (!reload && !command.value.trim())) return;
    const file = files.get(active), code = reload ? '' : command.value;
    const module = { source: file.source, code: editors[active].getValue() };
    const workspace = {
      active: file.source,
      modules: [...files.values()].map(file => ({ source: file.source, code: editors[file.id].getValue() })),
    };
    const id = ++nextId, entry = document.createElement('article'); entry.className = 'entry';
    text(entry, 'input', reload ? `Reload ${file.name}` : code.split('\n').map((line, index) => `${index ? '...>' : 'rascal>'} ${line}`).join('\n'));
    transcript.append(entry);
    pending = { id, entry, code, module, fileId: active, force, reload, revision: commandRevision };
    if (!reload && history.at(-1) !== code) history.push(code);
    historyIndex = history.length; draft = '';
    $('input-state').textContent = ''; controls('Running'); scroll();
    const current = worker, done = pending;
    current.evaluate({source: `repl:///command/${id}`, code, workspace, captureContent: current.capabilities.interactiveContent})
      .then(result => finishCommand(current, done, result))
      .catch(error => { if (worker === current) fail(error.message); });
  }
  function interrupt() {
    if (!worker?.busy || interrupting) return;
    worker.interrupt(); interrupting = true; controls('Interrupting…');
  }
  function clear() { void closePreview(); transcript.replaceChildren(...(pending ? [pending.entry] : [])); }
  function reset() {
    if (pending) text(pending.entry, 'notice', 'Reset stopped this command.');
    text(transcript, 'notice', 'Reset discarded all session bindings. Editor files are preserved.');
    history.length = 0; historyIndex = 0; draft = ''; setInput(''); $('input-state').textContent = ''; startWorker();
  }
  function recall(direction) {
    if (!history.length) return;
    if (historyIndex === history.length) draft = command.value;
    historyIndex = Math.max(0, Math.min(history.length, historyIndex + direction));
    setInput(historyIndex === history.length ? draft : history[historyIndex]); controls($('status').textContent);
  }
  command.addEventListener('input', () => { commandRevision++; refreshInput(); controls($('status').textContent); });
  command.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Enter' && !event.altKey) {
      if (event.ctrlKey || event.metaKey) { event.preventDefault(); submit(true); }
      else if (!event.shiftKey && command.selectionStart === command.value.length && command.selectionEnd === command.value.length) {
        if (!pending && ready) { event.preventDefault(); submit(); }
      }
    } else if (!event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && command.selectionStart === command.selectionEnd) {
      if (event.key === 'ArrowUp' && !command.value.slice(0, command.selectionStart).includes('\n')) { event.preventDefault(); recall(-1); }
      else if (event.key === 'ArrowDown' && !command.value.slice(command.selectionEnd).includes('\n')) { event.preventDefault(); recall(1); }
    }
  });
  document.addEventListener('keydown', event => {
    if (event.isComposing || event.defaultPrevented) return;
    const key = event.key.toLowerCase(), mod = event.ctrlKey || event.metaKey;
    if (mod && !event.altKey && key === 's') { event.preventDefault(); saveInBrowser(); }
    else if (mod && !event.altKey && key === 'o') { event.preventDefault(); $('file-upload').click(); }
    else if (mod && event.altKey && key === 'n') { event.preventDefault(); newFile(); }
    else if (event.ctrlKey && !event.metaKey && !event.altKey && key === 'c') {
      if (pending || worker?.busy) { event.preventDefault(); interrupt(); return; }
      const selection = window.getSelection()?.toString() || (document.activeElement === command && command.selectionStart !== command.selectionEnd) || Object.values(editors).some(cm => cm.hasFocus() && cm.hasSelection());
      if (selection) return;
      if (document.activeElement === command) { event.preventDefault(); setInput(''); $('input-state').textContent = ''; historyIndex = history.length; draft = ''; controls($('status').textContent); }
    } else if (event.ctrlKey && !event.altKey && key === 'l' && document.activeElement === command) { event.preventDefault(); clear(); }
  });
  $('editor-files').addEventListener('wheel', event => {
    if (!event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    event.currentTarget.scrollLeft += event.deltaY; event.preventDefault();
  }, {passive:false});
  $('new').onclick = newFile; $('save').onclick = saveAs; $('open').onclick = () => $('file-upload').click();
  $('settings').onclick = () => help.showModal(); $('reload').onclick = () => (pending || worker?.busy) ? interrupt() : submit(false, true);
  $('clear').onclick = clear; $('reset').onclick = reset;
  function applyTheme() {
    $('css_theme').href = `css/theme/${theme}.css`;
    Object.values(editors).forEach(cm => cm.requestMeasure());
  }
  $('theme-select').value = theme;
  $('theme-select').onchange = event => { theme = event.target.value; write('theme', theme); applyTheme(); };
  $('autocomplete-checkbox').checked = autocomplete;
  $('autocomplete-checkbox').onchange = event => {
    autocomplete = event.target.checked; write('autocomplete', autocomplete);
    Object.values(editors).forEach(editor => editor.setAutocomplete(autocomplete));
  };
  const checkerSetting = $('checker-checkbox');
  const manifestURL = new URL('runtime/manifest.json', document.baseURI);
  void (async () => {
    const response = await fetch(manifestURL);
    if (!response.ok) return;
    const manifest = await response.json();
    if (!manifest.checker) return;
    const {SavedModuleChecker} = await import('./checker.js');
    const workspaceURL = new URL(manifest.checker, manifestURL);
    function setChecker(enabled) {
      checker?.dispose();
      for (const file of files.values()) delete file.check;
      checker = enabled ? new SavedModuleChecker(runtimeModules, workspaceURL, refreshChecker) : null;
      refreshChecker();
    }
    checkerSetting.checked = read('checker-enabled', 'false') === 'true';
    checkerSetting.onchange = () => {
      write('checker-enabled', checkerSetting.checked);
      setChecker(checkerSetting.checked);
    };
    $('checker-setting').hidden = false;
    setChecker(checkerSetting.checked);
  })().catch(error => { console.warn('Cannot configure the type checker.', error); });
  const resizer = new Resizer($('resizer'), 'H', { callbackMove: () => Object.values(editors).forEach(cm => cm.requestMeasure()) });
  const mobile = matchMedia('(max-width:600px)');
  let column = read('layout', 'H') === 'V';
  function layout() {
    const stacked = column || mobile.matches;
    $('workspace').className = `workspace${stacked ? ' stacked' : ''}`;
    resizer.resizer.type = stacked ? 'V' : 'H';
    $('resizer').setAttribute('data-resizer-type', resizer.resizer.type);
    $('resizer').setAttribute('aria-orientation', stacked ? 'horizontal' : 'vertical');
    $('box_1').style.flexGrow = '1'; $('box_2').style.flexGrow = '1';
    Object.values(editors).forEach(cm => cm.requestMeasure());
    if (active !== null) files.get(active).tab.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  $('layout-select').value = column ? 'V' : 'H';
  $('layout-select').onchange = event => { column = event.target.value === 'V'; write('layout', column ? 'V' : 'H'); layout(); };
  $('resizer').addEventListener('keydown', event => {
    const stacked = resizer.resizer.type === 'V';
    if (!(stacked ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight']).includes(event.key)) return;
    event.preventDefault();
    const old = parseFloat($('box_1').style.flexGrow), other = parseFloat($('box_2').style.flexGrow);
    const ratio = Math.max(.1, Math.min(.9, old / (old + other) + (['ArrowUp', 'ArrowLeft'].includes(event.key) ? -.05 : .05)));
    $('box_1').style.flexGrow = ratio; $('box_2').style.flexGrow = 1 - ratio;
    Object.values(editors).forEach(cm => cm.requestMeasure());
  });
  for (const target of ['editor', 'toplevel']) {
    const stored = Number(read(`zoom-${target}`, '1.2'));
    const zoom = Number.isFinite(stored) ? Math.max(.6, Math.min(3, stored)) : 1.2;
    document.documentElement.style.setProperty(`--${target}-font-size`, `${zoom}em`);
  }
  document.querySelectorAll('[data-zoom]').forEach(button => button.onclick = () => {
    const [target, direction] = button.dataset.zoom.split(':');
    const key = `--${target}-font-size`, old = parseFloat(document.documentElement.style.getPropertyValue(key));
    const value = Math.max(.6, Math.min(3, old + Number(direction) * .1));
    document.documentElement.style.setProperty(key, `${value}em`); write(`zoom-${target}`, value);
    Object.values(editors).forEach(cm => cm.requestMeasure()); refreshInput();
  });
  window.addEventListener('resize', () => { refreshInput(); scroll(); }); mobile.addEventListener('change', layout);
  window.addEventListener('beforeunload', event => { if ([...files.values()].some(file => editors[file.id].getValue() !== file.savedCode)) { event.preventDefault(); event.returnValue = ''; } });
  if (storedFiles.size) {
    let restore = null;
    for (const file of storedFiles.values()) {
      const id = createFile(file.name, file.code, file.key);
      if (file.key === restoredActive) restore = id;
    }
    if (restore !== null) activate(restore);
  } else createFile('Main.rsc', 'module Main\n\nint increment(int n) = n + 1;\n');
  applyTheme(); layout(); refreshInput(); startWorker();
})();
