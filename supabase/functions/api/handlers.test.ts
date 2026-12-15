import { assert, assertEquals } from "jsr:@std/assert@1";
import { type Deps, handle } from "./handlers.ts";
import type { AssignmentRow, EventRow, ParticipantRow, Repo } from "./repo.ts";
import type { Mailer } from "../_shared/email.ts";

function memoryRepo(): Repo & { assignments: AssignmentRow[]; events: EventRow[] } {
  const events: EventRow[] = [];
  const parts: ParticipantRow[] = [];
  const assignments: (AssignmentRow & { email_error?: string | null })[] = [];
  const uid = () => crypto.randomUUID();
  return {
    assignments,
    events,
    async getEventBySlug(s) { return events.find((e) => e.slug === s) ?? null; },
    async getEventById(id) { return events.find((e) => e.id === id) ?? null; },
    async createEvent(row) {
      const e: EventRow = { ...row, id: uid(), status: "open", created_at: new Date().toISOString() };
      events.push(e);
      return e;
    },
    async listParticipants(id) { return parts.filter((p) => p.event_id === id); },
    async getParticipant(id) { return parts.find((p) => p.id === id) ?? null; },
    async upsertParticipant(eventId, p) {
      const ex = parts.find((x) => x.event_id === eventId && x.email.toLowerCase() === p.email.toLowerCase());
      if (ex) { Object.assign(ex, p); return true; }
      parts.push({ id: uid(), event_id: eventId, ...p });
      return false;
    },
    async deleteParticipant(id) { parts.splice(parts.findIndex((p) => p.id === id), 1); },
    async performDraw(eventId, pairs) {
      const e = events.find((x) => x.id === eventId)!;
      if (e.status !== "open") return false;
      e.status = "drawn";
      for (const p of pairs) assignments.push({ event_id: eventId, ...p, emailed_at: null });
      return true;
    },
    async listAssignments(id) { return assignments.filter((a) => a.event_id === id); },
    async markEmailed(eventId, giverId, error) {
      const a = assignments.find((x) => x.event_id === eventId && x.giver_id === giverId)!;
      if (error) a.email_error = error; else a.emailed_at = new Date().toISOString();
    },
  };
}

type Sent = { to: string; subject: string; html: string; text: string };
function setup(failFor: string[] = []) {
  const sent: Sent[] = [];
  const mailer: Mailer = async (to, msg) => {
    if (failFor.includes(to)) throw new Error("SMTP caído");
    sent.push({ to, ...msg });
  };
  const repo = memoryRepo();
  const deps: Deps = { repo, mailer, adminKey: "secreto-admin" };
  const call = (body: Record<string, unknown>) => handle(body, deps);
  return { sent, repo, deps, call };
}

async function createEvent(t: ReturnType<typeof setup>, name = "Navidad Hidalgo") {
  const r = await t.call({
    action: "create-event", adminKey: "secreto-admin", name, price_text: "$20.000", suggestions_count: 3,
    exchange_date: "2026-12-24", password: "pino"
  });
  assertEquals(r.status, 200, JSON.stringify(r.body));
  const { slug } = r.body.event as { slug: string };
  const id = (await t.repo.getEventBySlug(slug))!.id;
  return { id, slug };
}

async function eventWith(names: string[], failFor: string[] = []) {
  const t = setup(failFor);
  const { id, slug } = await createEvent(t);
  for (const n of names) {
    const j = await t.call({
      action: "join", slug, password: "pino", name: n, email: `${n.toLowerCase()}@x.com`,
      ideas: [`${n}-idea1`, `${n}-idea2`, `${n}-idea3`],
    });
    assertEquals(j.status, 200, JSON.stringify(j.body));
  }
  const org = (action: string, body: Record<string, unknown> = {}) =>
    t.call({ action, adminKey: "secreto-admin", slug, password: "pino", ...body });
  return { ...t, id, slug, org };
}

Deno.test("sorteo: 3 correos, nadie se recibe a sí mismo, ideas del receptor", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"]);
  const r = await t.org("org-draw");
  assertEquals(r.body, { ok: true, sent: 3, failed: 0 });
  assertEquals(t.sent.length, 3);
  for (const m of t.sent) {
    const me = m.to.split("@")[0];
    const receiver = m.text.match(/Te tocó regalarle a: (\w+)/)![1];
    assert(receiver.toLowerCase() !== me, `${me} se tocó a sí mismo`);
    assert(m.text.includes(`${receiver}-idea1`));
  }
});

Deno.test("sorteo doble → 409", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"]);
  const [a, b] = await Promise.all([
    t.org("org-draw"),
    t.org("org-draw"),
  ]);
  assertEquals([a.status, b.status].sort(), [200, 409]);
  assertEquals(t.sent.length, 3);
});

Deno.test("sorteo con menos de 3 → 400", async () => {
  const t = await eventWith(["Ana", "Luis"]);
  assertEquals((await t.org("org-draw")).status, 400);
});

Deno.test("correo fallido: los demás se envían y se puede reenviar", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"], ["luis@x.com"]);
  assertEquals((await t.org("org-draw")).body, { ok: true, sent: 2, failed: 1 });
  const st = await t.org("org-event-status");
  const ps = st.body.participants as { id: string; email: string; emailed: boolean }[];
  const luis = ps.find((p) => p.email === "luis@x.com")!;
  assertEquals(luis.emailed, false);
  assertEquals(ps.filter((p) => p.emailed).length, 2);
  t.deps.mailer = async (to, msg) => { t.sent.push({ to, ...msg }); };
  assertEquals((await t.org("org-resend", { participantId: luis.id })).body, { ok: true, sent: true });
  assertEquals(t.sent.at(-1)!.to, "luis@x.com");
});

Deno.test("respuestas de admin nunca revelan receptores", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"]);
  const responses = [
    await t.org("org-draw"),
    await t.org("org-event-status"),
  ];
  const ps = (responses[1].body.participants as { id: string }[]);
  responses.push(await t.org("org-resend", { participantId: ps[0].id }));
  for (const r of responses) {
    const s = JSON.stringify(r.body);
    assert(!s.includes("receiver"), s);
    assert(!s.includes("idea1"), s);
  }
});

Deno.test("join: mismo correo con otra forma actualiza, no duplica", async () => {
  const t = await eventWith(["Ana"]);
  const r = await t.call({
    action: "join", slug: t.slug, password: "pino", name: "Ana María", email: "  ANA@x.com ", ideas: ["a", "b", "c"],
  });
  assertEquals(r.body, { ok: true, updated: true });
  assertEquals((await t.repo.listParticipants(t.id)).length, 1);
});

Deno.test("join tras el sorteo → 409; contraseña mala → 401; organizador malo → 401", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"]);
  const bad = await t.call({ action: "event-info", slug: t.slug, password: "PINO" });
  assertEquals(bad.status, 401);
  const unknown = await t.call({ action: "event-info", slug: "no-existe", password: "pino" });
  assertEquals(unknown.body, bad.body);
  assertEquals((await t.call({ action: "org-event-status", adminKey: "secreto-admin", slug: t.slug, password: "otra" })).status, 401);
  await t.org("org-draw");
  const j = await t.call({ action: "join", slug: t.slug, password: "pino", name: "Pepe", email: "p@x.com", ideas: ["a", "b", "c"] });
  assertEquals(j.status, 409);
});

Deno.test("event-info devuelve datos públicos sin hash", async () => {
  const t = await eventWith(["Ana"]);
  const r = await t.call({ action: "event-info", slug: t.slug, password: "pino" });
  assertEquals(r.body.event, {
    slug: t.slug, name: "Navidad Hidalgo", price_text: "$20.000", suggestions_count: 3,
    exchange_date: "2026-12-24", status: "open", participant_count: 1,
  });
  assert(t.slug.startsWith("navidad-hidalgo-"));
});

Deno.test("quitar participante solo antes del sorteo", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi", "Tito"]);
  const ps = await t.repo.listParticipants(t.id);
  assertEquals((await t.org("org-remove-participant", { participantId: ps[3].id })).status, 200);
  await t.org("org-draw");
  assertEquals((await t.org("org-remove-participant", { participantId: ps[0].id })).status, 409);
});

Deno.test("organizador: solo su evento con su contraseña; la de otro evento no sirve", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"]);
  const mine = await t.org("org-event-status");
  assertEquals(mine.status, 200);
  assertEquals((mine.body.participants as unknown[]).length, 3);
  assert(!JSON.stringify(mine.body).includes("hash"));
  // Un amigo crea su propio evento con otra contraseña: no puede abrir el mío con la suya.
  const r = await t.call({
    action: "create-event", adminKey: "secreto-admin", name: "Familia del amigo", price_text: "$1",
    suggestions_count: 3, password: "otra-clave",
  });
  const friendSlug = (r.body.event as { slug: string }).slug;
  const asFriend = (slug: string, password: string) =>
    t.call({ action: "org-event-status", adminKey: "secreto-admin", slug, password });
  assertEquals((await asFriend(t.slug, "otra-clave")).status, 401);
  assertEquals((await asFriend(friendSlug, "otra-clave")).status, 200);
});

Deno.test("organizador no puede tocar participantes de otro evento", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"]);
  const other = await createEvent(t, "Otra familia");
  await t.call({
    action: "join", slug: other.slug, password: "pino", name: "Extraño", email: "e@x.com", ideas: ["a", "b", "c"],
  });
  const stranger = (await t.repo.listParticipants(other.id))[0];
  assertEquals((await t.org("org-remove-participant", { participantId: stranger.id })).status, 404);
  assertEquals((await t.repo.listParticipants(other.id)).length, 1);
  await t.org("org-draw");
  assertEquals((await t.org("org-resend", { participantId: stranger.id })).status, 404);
});

Deno.test("no existe lista de eventos; crear exige ADMIN_KEY y contraseña", async () => {
  const t = setup();
  assertEquals((await t.call({ action: "admin-list-events", adminKey: "secreto-admin" })).status, 400);
  const base = { action: "create-event", name: "X", price_text: "$1", suggestions_count: 3, password: "pino" };
  assertEquals((await t.call({ ...base, adminKey: "mala" })).status, 401);
  assertEquals((await t.call({ ...base, adminKey: "secreto-admin", password: "" })).status, 400);
});

Deno.test("panel: un familiar con enlace y contraseña del evento pero sin ADMIN_KEY no entra", async () => {
  const t = await eventWith(["Ana", "Luis", "Sofi"]);
  for (const action of ["org-event-status", "org-draw", "org-remove-participant", "org-resend"]) {
    const r = await t.call({ action, slug: t.slug, password: "pino" });
    assertEquals(r.status, 401, action);
    const r2 = await t.call({ action, adminKey: "mala", slug: t.slug, password: "pino" });
    assertEquals(r2.status, 401, action);
  }
  assertEquals((await t.repo.listAssignments(t.id)).length, 0);
  assertEquals((await t.call({ action: "admin-login", adminKey: "secreto-admin" })).status, 200);
  assertEquals((await t.call({ action: "admin-login", adminKey: "mala" })).status, 401);
});
