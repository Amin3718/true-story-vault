import path from "node:path";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createEpisodeApiServer } from "./app.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const envPath = path.join(root, ".env");
if (existsSync(envPath) && typeof process.loadEnvFile === "function") process.loadEnvFile(envPath);
const dataDirectory = process.env.TRUE_STORIES_DATA_DIR ?? path.join(root, "data", "episodes");
const port = Number(process.env.API_PORT ?? 8787);
const server = createEpisodeApiServer({ dataDirectory });

server.listen(port, "0.0.0.0", () => {
  console.log(`Episode API listening on http://0.0.0.0:${port}`);
  console.log(`Episode files stored in ${dataDirectory}`);
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
