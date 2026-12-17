import { app, openDb } from "./app.ts";
const port = Number(process.env.PORT || 5173);
const temporary = process.argv.includes("--temporary");
if (temporary)
  console.log("Temporary demo. Changes disappear when the server stops.");
app(openDb(temporary ? ":memory:" : "demo.sqlite")).listen(
  port,
  "127.0.0.1",
  () => {
    console.log("WarmLink at http://127.0.0.1:" + port);
  },
);
