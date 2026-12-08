/* eslint-disable @typescript-eslint/no-require-imports -- preloaded with node --require, so it must be CommonJS */
// `server-only` throws outside a Next server build, and the app has no top-level copy of it. Scripts that
// import server code preload this to resolve it to the same empty stub Vitest uses.
const Module = require("node:module");
const stub = require("node:path").join(__dirname, "../vitest.server-only-stub.ts");
const resolve = Module._resolveFilename;
Module._resolveFilename = function (request, ...rest) {
  return request === "server-only" ? stub : resolve.call(this, request, ...rest);
};
