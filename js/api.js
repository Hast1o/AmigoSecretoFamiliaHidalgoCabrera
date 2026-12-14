import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";

export async function callApi(action, payload = {}) {
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/api`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        // Las claves nuevas (sb_publishable_…) no son JWT: solo van en `apikey`.
        ...(SUPABASE_ANON_KEY.startsWith("eyJ") ? { Authorization: `Bearer ${SUPABASE_ANON_KEY}` } : {}),
      },
      body: JSON.stringify({ action, ...payload }),
    });
  } catch {
    throw new Error("No se pudo conectar, inténtalo de nuevo");
  }
  const data = await res.json().catch(() => ({ ok: false, error: "Respuesta inesperada del servidor" }));
  if (!data.ok) throw new Error(data.error || "Algo salió mal");
  return data;
}

export function formatDate(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Crea un elemento con texto seguro (nunca innerHTML con datos del usuario). */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v === true) node.setAttribute(k, "");
    else if (v !== false && v != null) node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}

export function setBusy(button, busy, label) {
  button.disabled = busy;
  if (label) button.textContent = label;
}
