/**
 * Entry serverless — monta a economy API sob `/api/*` na Vercel (runtime Node).
 * Dev local continua em `src/index.ts` (porta 8787, sem prefixo).
 * Empacotado por tools/build-api-vercel.mjs em .vercel/output/functions/api.func.
 */
import { Hono } from "hono";
import { handle } from "@hono/node-server/vercel";
import { createApiApp } from "./app";

const { app: economy } = createApiApp();

const app = new Hono();
app.route("/api", economy);

export default handle(app);
