// Keep compression off the request path. Vite clears dist on each build.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

for (const name of readdirSync("dist/assets")) {
  if (!/\.(css|js)$/.test(name)) continue;
  const path = "dist/assets/" + name;
  writeFileSync(path + ".gz", gzipSync(readFileSync(path), { level: 9 }));
}
