// Bundles the server (and the load test) for the VPS into deploy/.
// The commit hash goes into the bundle and shows up on /health and in the
// `config` log line, so you can tell which build is running.
import { execSync } from "node:child_process";
import { build } from "esbuild";

const git = (cmd) => {
  try {
    return execSync(`git ${cmd}`, { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
};
const commit = git("rev-parse --short HEAD") || "unknown";
// Uncommitted changes in what the bundle is built from.
const dirty = git("status --porcelain -- . ../../packages") !== "";
const version = dirty ? `${commit}-dirty` : commit;

const common = {
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: ["bufferutil", "utf-8-validate"],
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
  logLevel: "warning",
};

await build({
  ...common,
  entryPoints: ["src/index.ts"],
  outfile: "deploy/server.mjs",
  define: { __AFD_VERSION__: JSON.stringify(version) },
});
await build({ ...common, entryPoints: ["scripts/loadtest.ts"], outfile: "deploy/loadtest.mjs" });
console.log(`deploy/server.mjs e deploy/loadtest.mjs gerados (versão ${version})`);
