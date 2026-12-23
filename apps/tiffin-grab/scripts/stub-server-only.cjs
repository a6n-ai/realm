/* eslint-disable @typescript-eslint/no-require-imports -- preloaded with node --require, so it must be CommonJS */
// `server-only` throws outside a Next server build, and the app has no top-level copy of it. Scripts that
// import server code preload this to resolve it to the same empty stub Vitest uses.
// @tanstack/react-start is ESM-only (no "require" export), and lib/web/navigation.ts imports it: a script never
// serves a request, so it gets the two calls that file makes, as no-ops.
const Module = require("node:module");
const stub = require("node:path").join(__dirname, "../vitest.server-only-stub.ts");
const startStubs = {
  "@tanstack/react-start": { createServerOnlyFn: (fn) => fn },
  "@tanstack/react-start/server": { setResponseStatus: () => {} },
};
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === "server-only" ? stub : resolve.call(this, request, ...rest);
};
const load = Module._load;
Module._load = function (request, ...rest) {
  return request in startStubs ? startStubs[request] : load.call(this, request, ...rest);
};
