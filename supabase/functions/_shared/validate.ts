type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function normalizeEmail(s: string): string {
  return s.trim().toLowerCase();
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

export function validateJoin(
  input: { name: unknown; email: unknown; ideas: unknown },
  n: number,
): Result<{ name: string; email: string; ideas: string[] }> {
  const name = str(input.name);
  if (name.length < 1 || name.length > 60) return { ok: false, error: "Escribe tu nombre (máximo 60 caracteres)" };
  const email = normalizeEmail(str(input.email));
  if (!EMAIL_RE.test(email)) return { ok: false, error: "El correo no es válido" };
  if (!Array.isArray(input.ideas) || input.ideas.length !== n) {
    return { ok: false, error: `Debes escribir exactamente ${n} ideas de regalo` };
  }
  const ideas = input.ideas.map(str);
  if (ideas.some((i) => i.length < 1 || i.length > 200)) {
    return { ok: false, error: "Cada idea debe tener entre 1 y 200 caracteres" };
  }
  return { ok: true, value: { name, email, ideas } };
}

export function validateEvent(input: Record<string, unknown>): Result<{
  name: string;
  price_text: string;
  suggestions_count: number;
  exchange_date: string | null;
  password: string;
  organizer_password: string;
}> {
  const name = str(input.name);
  if (name.length < 1 || name.length > 80) return { ok: false, error: "Escribe un nombre para el evento" };
  const price_text = str(input.price_text);
  if (price_text.length < 1 || price_text.length > 60) return { ok: false, error: "Indica el precio" };
  const n = Number(input.suggestions_count);
  if (!Number.isInteger(n) || n < 1 || n > 10) return { ok: false, error: "Las sugerencias deben ser entre 1 y 10" };
  const d = str(input.exchange_date);
  if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) return { ok: false, error: "Fecha no válida" };
  const password = typeof input.password === "string" ? input.password : "";
  if (password.length < 4) return { ok: false, error: "La contraseña del evento debe tener al menos 4 caracteres" };
  const organizer_password = typeof input.organizer_password === "string" ? input.organizer_password : "";
  if (organizer_password.length < 6) {
    return { ok: false, error: "La contraseña de organizador debe tener al menos 6 caracteres" };
  }
  if (organizer_password === password) {
    return { ok: false, error: "La contraseña de organizador debe ser distinta a la del evento" };
  }
  return {
    ok: true,
    value: { name, price_text, suggestions_count: n, exchange_date: d || null, password, organizer_password },
  };
}
