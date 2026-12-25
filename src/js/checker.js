const commandSource = 'checker:///saved-module';
const sourcePrefix = 'memory://browser-checker';

function literal(text) {
  return JSON.stringify(text).replace(/[<>']/gu, character => '\\' + character);
}

async function workspaceAt(url, signal) {
  const response = await fetch(url, {signal});
  if (!response.ok) throw new Error(`Cannot load the checker (HTTP ${response.status}).`);
  return response.json();
}

export class SavedModuleChecker {
  constructor(runtimeModules, workspaceURL, onChange) {
    this.runtimeModules = runtimeModules;
    this.workspaceURL = workspaceURL;
    this.onChange = onChange;
    this.pending = new Map();
    this.abort = new AbortController();
  }

  enqueue(id, job) {
    this.pending.set(id, job);
    if (!this.running) void this.run();
  }

  forget(id) { this.pending.delete(id); }

  dispose() {
    this.abort.abort();
    this.pending.clear();
    this.runtime?.dispose();
  }

  async start() {
    const [{RascalRuntime, wasmURL}, workspace] = await Promise.all([
      this.runtimeModules, workspaceAt(this.workspaceURL, this.abort.signal),
    ]);
    this.abort.signal.throwIfAborted();
    this.runtime = new RascalRuntime({
      wasmURL,
      preparedModules: new URL('./modules.prepared', this.workspaceURL).href,
      projectRoots: {'checker-models': new URL('./models/', this.workspaceURL).href},
    });
    this.runtime.onFatal = () => { this.workspace = null; this.runtime = null; };
    await this.runtime.ready;
    const result = await this.runtime.evaluate({source: commandSource, code: 'true;', workspace});
    if (result.diagnostic) throw new Error(result.diagnostic.message);
    this.workspace = workspace;
  }

  async run() {
    this.running = true;
    while (this.pending.size) {
      const [id, job] = this.pending.entries().next().value;
      try {
        if (!this.workspace) {
          job.phase = 'loading';
          this.onChange();
          await this.start();
        }
        if (this.pending.get(id) !== job) continue;
        this.pending.delete(id);
        job.phase = 'checking';
        this.onChange();
        const {diagnostics, types, definitions} = await this.check(job);
        job.diagnostics = diagnostics;
        job.types = types;
        job.definitions = definitions;
        job.phase = 'done';
      } catch (error) {
        if (this.pending.get(id) === job) this.pending.delete(id);
        job.phase = 'failed';
        job.error = error.message;
        if (!this.workspace) {
          this.runtime?.dispose();
          this.runtime = null;
        }
      }
      if (!this.abort.signal.aborted) this.onChange();
    }
    this.running = false;
  }

  async check(job) {
    const sources = [...job.sources].map(([name, code]) => `${literal(name)}:${literal(code)}`);
    const result = await this.runtime.evaluate({
      source: commandSource,
      code: `checkSavedModule(${literal(job.name)}, (${sources.join(',')}));`,
      workspace: this.workspace,
    });
    if (result.diagnostic) {
      const diagnostic = result.diagnostic;
      const {source, offset, length, begin} = diagnostic.location;
      if (diagnostic.kind === 'ParseError' && source.startsWith(`${sourcePrefix}/`)) {
        const message = `Syntax error at line ${begin.line}, column ${begin.column + 1}.`;
        return {diagnostics: [{source: new URL(source).pathname, offset, length, severity: 'error', message}], types: [], definitions: []};
      }
      throw new Error(diagnostic.message);
    }
    const report = JSON.parse(result.output.trimEnd().split('\n').at(-1));
    if (report.unavailableImport) {
      throw new Error(`Import ${report.unavailableImport} needs a saved local module or a compatible type model.`);
    }
    if (!Array.isArray(report.diagnostics) || !Array.isArray(report.types) || !Array.isArray(report.definitions)) {
      throw new Error('The checker SDK did not return diagnostics, types, and definitions.');
    }
    return report;
  }
}
