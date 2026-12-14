import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const children = [];
let shuttingDown = false;

function start(label, args) {
  const child = spawn(process.execPath, args, { cwd: root, env: process.env, stdio: "inherit" });
  child.label = label;
  children.push(child);
  child.on("error", (error) => {
    console.error(`${label} failed to start:`, error);
    shutdown(1);
  });
  child.on("exit", (code, signal) => {
    if (!shuttingDown) {
      console.error(`${label} stopped (${signal ?? code ?? "unknown"}).`);
      shutdown(code || 1);
    }
  });
}

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
  }
  setTimeout(() => process.exit(code), 100).unref();
}

start("Episode API", [path.join(root, "server/index.mjs")]);
start("Vite preview", [path.join(root, "node_modules/vite/bin/vite.js"), "preview", "--host", "0.0.0.0"]);

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));
