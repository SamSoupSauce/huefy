# Contributing

With [Node.js 26](../.nvmrc), run `npm ci` and then `npm run dev` from the repo root to start [Studio](http://localhost:5173/studio).

To test the gallery API locally, follow the [backend setup](../docs/ARCHITECTURE.md#backend).

## Work on the VS Code extension

Run `npm run extension:install` from the repo root. Open the repo in VS Code, press **F5**, then run **Huefy: Live Studio** in the new window.

## Pull requests

Run `npm run check` (requires Python 3.11+) and [test the part you changed](../scripts/README.md). In the PR, describe what changed and how you tested it.
