// Local entry point: `npm start` (zero-dependency Node 24).
import { createServer } from "node:http";
import { createApp } from "./src/app.js";

const port = Number(process.env.PORT || 3000);
const { handler } = createApp();
createServer(handler).listen(port, () => {
  console.log(`Voice receptionist (synthetic demo) listening on http://localhost:${port}`);
  console.log(`Owner dashboard demo sign-in: owner / demo1234 (synthetic, change via env)`);
});
