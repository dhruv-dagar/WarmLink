import { app, openDb } from "./app.ts";
const port = Number(process.env.PORT || 5173);
app(openDb("demo.sqlite")).listen(port, "127.0.0.1", () => {
  console.log("WarmLink at http://127.0.0.1:" + port);
});
