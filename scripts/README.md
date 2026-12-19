# Tests and builds

Run commands from the repository root after [setup](../.github/CONTRIBUTING.md). The export tests in `npm run check` require Python 3.11+.

| Task | Command |
| --- | --- |
| Check imports, lint, build web and CLI, run unit tests | `npm run check` |
| Include extension dependencies and compilation | `npm run check:full` |
| Check shared controls and design tokens | `npm run design:audit:gate` |
| Test in a VS Code extension host | `npm run test:extension` |
| Build the VSIX | `npm run extension:package` |
| Check license notices | `node scripts/generate-third-party-notices.mjs --check` |

## Browser tests

```sh
npx playwright install chromium webkit
npm run test:e2e
npm run test:feed
npm run test:visual
```

`npm run test:feed` builds a separate preview on port 4175. Playwright mocks the gallery, publish, like, and delete requests. CI runs both browser suites.

`npm run test:api` reads `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your shell. Run write checks on a disposable project with `HUEFY_SUPABASE_LIVE_WRITE_SMOKE=1`. The signed-in like test also needs `HUEFY_SUPABASE_ACCESS_TOKEN`.

## Exports

Run `npm run build` and `npm run cli:build` before `npm run qa:exports`. The checks compare web downloads with CLI output.

On macOS, `qa:exports` requires Ghostty by default. To skip missing native validators, run `npm run qa:exports -- --allow-missing-native-validators`.
