// Node runtime smoke for every public package entry, run AFTER a fresh
// build (`pnpm --filter @applicaudia/inkbridge smoke:node`):
//   ESM:  import '@applicaudia/inkbridge', '.../core', '.../web' execute in
//         plain Node ESM (their graphs are Node-safe: react loads as CJS);
//         '.../native' is RESOLVED via import.meta.resolve — executing it
//         pulls react-native, which only loads inside a Metro/RN runtime.
//   CJS:  require '.' and './core' execute; './native' is require.resolve'd
//         for the same reason.
// A resolution or evaluation failure exits non-zero with the specifier
// named. This is the CI-provable half of the Node-compat contract; the
// browser/RN runtime halves live with their bundlers.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const entries = {
  esmRoot: '@applicaudia/inkbridge',
  esmCore: '@applicaudia/inkbridge/core',
  esmWeb: '@applicaudia/inkbridge/web',
  esmNative: '@applicaudia/inkbridge/native',
  cjsRoot: '@applicaudia/inkbridge',
  cjsCore: '@applicaudia/inkbridge/core',
  cjsNative: '@applicaudia/inkbridge/native',
};

// Node ESM matches the "import" condition (bundlers/RN match "react-native");
// resolution — not execution — is the ./native proof in plain Node.
const resolvedEsmNative = import.meta.resolve(entries.esmNative);
if (!resolvedEsmNative.endsWith('dist/esm/native/index.js')) {
  throw new Error(`./native ESM condition resolved to ${resolvedEsmNative}`);
}

const coreModule = await import(entries.esmCore);
if (typeof coreModule.activeStrokeShape !== 'function' || typeof coreModule.decodeInkPage !== 'function') {
  throw new Error('./core ESM entry lost its exports');
}

const rootModule = await import(entries.esmRoot);
if (typeof rootModule.InkCanvas !== 'function' || typeof rootModule.InkView !== 'function') {
  throw new Error('root ESM entry lost its component exports');
}

const webModule = await import(entries.esmWeb);
if (typeof webModule.InkCanvas !== 'function') {
  throw new Error('./web ESM entry lost its component exports');
}

const cjsCore = require(entries.cjsCore);
if (typeof cjsCore.activeStrokeShape !== 'function') {
  throw new Error('./core CJS entry lost its exports');
}

const cjsRoot = require(entries.cjsRoot);
if (typeof cjsRoot.InkCanvas !== 'function') {
  throw new Error('root CJS entry lost its component exports');
}

const resolvedCjsNative = require.resolve(entries.cjsNative);
if (!resolvedCjsNative.endsWith('dist/native/index.js')) {
  throw new Error(`./native CJS condition resolved to ${resolvedCjsNative}`);
}

console.log('smoke-node-entries: all four entries resolved and the Node-safe ones executed (ESM ., ./core, ./web; CJS ., ./core; ./native resolution-proven on both module systems)');
