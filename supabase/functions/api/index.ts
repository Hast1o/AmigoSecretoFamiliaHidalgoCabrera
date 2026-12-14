import { handle } from "./handlers.ts";
import { supabaseRepo } from "./supabaseRepo.ts";
import { gmailMailer, type Mailer } from "../_shared/email.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const repo = supabaseRepo(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
let mailer: Mailer | null = null;
const lazyMailer: Mailer = (to, msg) => (mailer ??= gmailMailer())(to, msg);

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
  if (request.method !== "POST") return json(405, { ok: false, error: "Método no permitido" });
  let body: Record<string, unknown>;
  try {
    body = await request.json();
    if (!body || typeof body !== "object") throw new Error();
  } catch {
    return json(400, { ok: false, error: "Petición no válida" });
  }
  try {
    const res = await handle(body, { repo, mailer: lazyMailer, adminKey: Deno.env.get("ADMIN_KEY") ?? "" });
    return json(res.status, res.body);
  } catch (err) {
    console.error(err);
    return json(500, { ok: false, error: "Error del servidor, inténtalo de nuevo" });
  }
});
