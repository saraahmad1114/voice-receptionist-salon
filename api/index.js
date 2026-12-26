// Vercel serverless handler (see vercel.json). Static files in public/ are
// served by Vercel; /api/* rewrites here. NOTE: the default in-memory store
// resets between serverless invocations/instances — use Supabase
// (supabase/schema.sql) for durable production data. See README "Deploy".
import { createApp } from "../src/app.js";

const { handler } = createApp();
export default handler;
