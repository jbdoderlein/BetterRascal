# Shared agent instructions

These instructions apply to all contributors and coding agents.

- Keep this repository independent of the runtime source checkout.
- Build the IDE with Python and an explicit packaged SDK directory.
- Keep generated SDK and library files in `dist/`. Do not copy them into `src/`.
- Use `runtime/index.js` and its exported `wasmURL` to access the SDK.
- Select optional library packs explicitly. Enforce their declared dependencies.
- Configure module, project, and asset roots from the selected library manifests.
- Load module sources on demand.
- Do not preserve backward compatibility unless the user requests it.
- Remove obsolete paths. Use the simplest implementation that meets the requirements.
- Explain architectural decisions. Obtain user confirmation before implementation.
- Do not request confirmation again for an approved decision.
- Use ASD-STE100 for user communication, code documentation, and specifications.
- Do not apply that format to scientific papers or text intended for other people.
- Preserve existing Git history and other contributors' changes.
- Do not commit, publish, deploy, or change remotes unless the task authorizes the action.
- Coordinate any service-worker or GitHub Pages isolation work before implementation.
- Run browser checks against `dist/`. Keep fixtures and checks inside this repository.
- Keep core protocol and language comparison checks in the runtime repository.
- Report changed files, executed checks, unresolved issues, and interface changes.
