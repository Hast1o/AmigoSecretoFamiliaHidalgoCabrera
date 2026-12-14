import { drawPairs } from "../_shared/draw.ts";
import { hashPassword, safeEqual, verifyPassword } from "../_shared/password.ts";
import { validateEvent, validateJoin } from "../_shared/validate.ts";
import { type Mailer, renderAssignmentEmail } from "../_shared/email.ts";
import type { EventRow, ParticipantRow, Repo } from "./repo.ts";

export type Deps = { repo: Repo; mailer: Mailer; adminKey: string };
export type Res = { status: number; body: Record<string, unknown> };
type Req = { action?: unknown; [k: string]: unknown };

const ok = (data: Record<string, unknown> = {}): Res => ({ status: 200, body: { ok: true, ...data } });
const fail = (status: number, error: string): Res => ({ status, body: { ok: false, error } });
const str = (v: unknown) => (typeof v === "string" ? v : "");

function slugify(name: string): string {
  const base = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30) || "evento";
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => "abcdefghjkmnpqrstuvwxyz23456789"[b % 31])
    .join("");
  return `${base}-${rnd}`;
}

function publicEvent(e: EventRow, participantCount: number) {
  return {
    id: e.id,
    slug: e.slug,
    name: e.name,
    price_text: e.price_text,
    suggestions_count: e.suggestions_count,
    exchange_date: e.exchange_date,
    status: e.status,
    participant_count: participantCount,
    created_at: e.created_at,
  };
}

async function openEvent(deps: Deps, req: Req): Promise<EventRow | Res> {
  const e = await deps.repo.getEventBySlug(str(req.slug));
  if (!e || !(await verifyPassword(str(req.password), e.password_hash))) return fail(401, "Contraseña incorrecta");
  return e;
}

async function sendOne(
  deps: Deps,
  e: EventRow,
  giver: ParticipantRow,
  receiver: ParticipantRow,
): Promise<boolean> {
  try {
    const msg = renderAssignmentEmail({
      eventName: e.name,
      giverName: giver.name,
      receiverName: receiver.name,
      priceText: e.price_text,
      exchangeDate: e.exchange_date,
      ideas: receiver.ideas,
    });
    await deps.mailer(giver.email, msg);
    await deps.repo.markEmailed(e.id, giver.id, null);
    return true;
  } catch (err) {
    await deps.repo.markEmailed(e.id, giver.id, String((err as Error)?.message ?? err).slice(0, 500))
      .catch(() => {});
    return false;
  }
}

export async function handle(req: Req, deps: Deps): Promise<Res> {
  const action = str(req.action);
  const { repo } = deps;

  // ---- Acciones públicas (requieren contraseña del evento) ----
  if (action === "event-info") {
    const e = await openEvent(deps, req);
    if ("status" in e && "body" in e) return e;
    const count = (await repo.listParticipants(e.id)).length;
    const { id: _id, created_at: _c, ...pub } = publicEvent(e, count);
    return ok({ event: pub });
  }

  if (action === "join") {
    const e = await openEvent(deps, req);
    if ("status" in e && "body" in e) return e;
    if (e.status !== "open") return fail(409, "El sorteo ya se realizó");
    const v = validateJoin({ name: req.name, email: req.email, ideas: req.ideas }, e.suggestions_count);
    if (!v.ok) return fail(400, v.error);
    const updated = await repo.upsertParticipant(e.id, v.value);
    return ok({ updated });
  }

  // ---- Acciones de administrador ----
  if (!action.startsWith("admin-")) return fail(400, "Acción desconocida");
  if (!deps.adminKey || !safeEqual(str(req.adminKey), deps.adminKey)) {
    return fail(401, "Clave de administrador incorrecta");
  }

  if (action === "admin-login") return ok();

  if (action === "admin-list-events") {
    const events = await repo.listEvents();
    const out = [];
    for (const e of events) out.push(publicEvent(e, (await repo.listParticipants(e.id)).length));
    return ok({ events: out });
  }

  if (action === "admin-create-event") {
    const v = validateEvent(req);
    if (!v.ok) return fail(400, v.error);
    const { password, ...rest } = v.value;
    const e = await repo.createEvent({ ...rest, slug: slugify(rest.name), password_hash: await hashPassword(password) });
    return ok({ event: { id: e.id, slug: e.slug } });
  }

  if (action === "admin-event-status") {
    const e = await repo.getEventById(str(req.eventId));
    if (!e) return fail(404, "Evento no encontrado");
    const ps = await repo.listParticipants(e.id);
    const as = e.status === "drawn" ? await repo.listAssignments(e.id) : [];
    const emailed = new Map(as.map((a) => [a.giver_id, a.emailed_at !== null]));
    return ok({
      event: publicEvent(e, ps.length),
      participants: ps.map((p) => ({
        id: p.id,
        name: p.name,
        email: p.email,
        ideas_complete: p.ideas.length === e.suggestions_count,
        emailed: e.status === "drawn" ? (emailed.get(p.id) ?? false) : null,
      })),
    });
  }

  if (action === "admin-remove-participant") {
    const p = await repo.getParticipant(str(req.participantId));
    if (!p) return fail(404, "Participante no encontrado");
    const e = await repo.getEventById(p.event_id);
    if (e?.status !== "open") return fail(409, "No se puede quitar a nadie después del sorteo");
    await repo.deleteParticipant(p.id);
    return ok();
  }

  if (action === "admin-draw") {
    const e = await repo.getEventById(str(req.eventId));
    if (!e) return fail(404, "Evento no encontrado");
    if (e.status !== "open") return fail(409, "El sorteo ya se realizó");
    const ps = await repo.listParticipants(e.id);
    if (ps.length < 3) return fail(400, "Se necesitan al menos 3 participantes");
    const pairs = drawPairs(ps.map((p) => p.id));
    if (!(await repo.performDraw(e.id, pairs))) return fail(409, "El sorteo ya se realizó");
    const byId = new Map(ps.map((p) => [p.id, p]));
    let sent = 0;
    for (const pair of pairs) {
      if (await sendOne(deps, e, byId.get(pair.giver_id)!, byId.get(pair.receiver_id)!)) sent++;
    }
    return ok({ sent, failed: pairs.length - sent });
  }

  if (action === "admin-resend") {
    const giver = await repo.getParticipant(str(req.participantId));
    if (!giver) return fail(404, "Participante no encontrado");
    const e = await repo.getEventById(giver.event_id);
    if (!e || e.status !== "drawn") return fail(409, "El sorteo aún no se ha hecho");
    const a = (await repo.listAssignments(e.id)).find((x) => x.giver_id === giver.id);
    const receiver = a && (await repo.getParticipant(a.receiver_id));
    if (!receiver) return fail(404, "No se encontró la asignación");
    return ok({ sent: await sendOne(deps, e, giver, receiver) });
  }

  return fail(400, "Acción desconocida");
}

