import { assert, assertEquals, assertNotEquals, assertThrows } from "jsr:@std/assert@1";
import { drawPairs } from "./draw.ts";
import { hashPassword, verifyPassword } from "./password.ts";
import { normalizeEmail, validateEvent, validateJoin } from "./validate.ts";
import { renderAssignmentEmail } from "./email.ts";

Deno.test("drawPairs: permutación válida, un solo ciclo, nadie a sí mismo", () => {
  for (const size of [3, 4, 10, 50]) {
    const ids = Array.from({ length: size }, (_, i) => `p${i}`);
    for (let rep = 0; rep < 100; rep++) {
      const pairs = drawPairs(ids);
      assertEquals(pairs.length, size);
      assertEquals(new Set(pairs.map((p) => p.giver_id)).size, size);
      assertEquals(new Set(pairs.map((p) => p.receiver_id)).size, size);
      for (const p of pairs) assertNotEquals(p.giver_id, p.receiver_id);
      const next = new Map(pairs.map((p) => [p.giver_id, p.receiver_id]));
      let cur = ids[0], steps = 0;
      do { cur = next.get(cur)!; steps++; } while (cur !== ids[0]);
      assertEquals(steps, size);
    }
  }
});

Deno.test("drawPairs: menos de 3 lanza error", () => {
  assertThrows(() => drawPairs(["a", "b"]), Error, "Se necesitan al menos 3 participantes");
});

Deno.test("password: verifica y distingue mayúsculas, salt distinto", async () => {
  const h = await hashPassword("navidad");
  assert(await verifyPassword("navidad", h));
  assert(!(await verifyPassword("Navidad", h)));
  assertNotEquals(h, await hashPassword("navidad"));
  assert(!(await verifyPassword("x", "basura")));
});

Deno.test("normalizeEmail", () => {
  assertEquals(normalizeEmail("  Ana@Mail.COM "), "ana@mail.com");
});

Deno.test("validateJoin", () => {
  const base = { name: " Ana ", email: " Ana@X.com " };
  assert(!validateJoin({ ...base, ideas: ["a", "b"] }, 3).ok);
  assert(!validateJoin({ ...base, ideas: ["a", " ", "c"] }, 3).ok);
  assert(!validateJoin({ ...base, ideas: ["a", "b", "c", "d"] }, 3).ok);
  assert(!validateJoin({ ...base, email: "ana", ideas: ["a", "b", "c"] }, 3).ok);
  assert(!validateJoin({ ...base, name: "  ", ideas: ["a", "b", "c"] }, 3).ok);
  const r = validateJoin({ ...base, ideas: [" a ", "b", "c"] }, 3);
  assert(r.ok);
  if (r.ok) assertEquals(r.value, { name: "Ana", email: "ana@x.com", ideas: ["a", "b", "c"] });
});

Deno.test("validateEvent", () => {
  const ok = { name: "Navidad", price_text: "$20.000", suggestions_count: 3, exchange_date: "2026-12-24", password: "1234", organizer_password: "jefe-123" };
  assert(validateEvent(ok).ok);
  assert(!validateEvent({ ...ok, organizer_password: "12345" }).ok);
  assert(!validateEvent({ ...ok, organizer_password: "1234" }).ok, "corta");
  assert(!validateEvent({ ...ok, password: "jefe-123" }).ok, "igual a la del evento");
  assert(!validateEvent({ ...ok, password: "12" }).ok);
  assert(!validateEvent({ ...ok, suggestions_count: 0 }).ok);
  assert(!validateEvent({ ...ok, suggestions_count: 2.5 }).ok);
  const r = validateEvent({ ...ok, exchange_date: "" });
  assert(r.ok && r.value.exchange_date === null);
});

const emailData = {
  eventName: "Navidad 2026", giverName: "Ana", receiverName: "Luis",
  priceText: "$20.000", exchangeDate: "2026-12-24" as string | null, ideas: ["Libro", "Bufanda", "Café"],
};

Deno.test("email: asunto, receptor, ideas y fecha", () => {
  const m = renderAssignmentEmail(emailData);
  assertEquals(m.subject, "🎁 Tu amigo invisible — Navidad 2026");
  for (const s of ["Luis", "Libro", "Bufanda", "Café", "24/12/2026"]) assert(m.html.includes(s) && m.text.includes(s));
});

Deno.test("email: escapa HTML y omite fecha nula", () => {
  const m = renderAssignmentEmail({ ...emailData, receiverName: "<b>x</b>", exchangeDate: null });
  assert(m.html.includes("&lt;b&gt;x&lt;/b&gt;"));
  assert(!m.html.includes("<b>x</b>"));
  assert(!m.html.includes("Fecha"));
});
