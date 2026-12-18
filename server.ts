import { app, openDb } from "./app.ts";
const port = Number(process.env.PORT || 5173);
const temporary = process.argv.includes("--temporary");
if (temporary)
  console.log("Temporary demo. Changes disappear when the server stops.");
const server = app(openDb(temporary ? ":memory:" : "demo.sqlite"));
server.listen(port, "127.0.0.1", () => {
  // PORT=0 lets the OS assign a free port for isolated browser checks.
  const bound = server.address();
  if (bound && typeof bound !== "string")
    console.log("WarmLink at http://127.0.0.1:" + bound.port);
});
