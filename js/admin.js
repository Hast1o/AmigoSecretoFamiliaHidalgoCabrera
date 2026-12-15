import { callApi, el, formatDate, setBusy } from "./api.js";

const $ = (id) => document.getElementById(id);
const views = ["view-login", "view-start", "view-detail"];
const show = (id) => views.forEach((v) => $(v).classList.toggle("hidden", v !== id));
const msg = (id, text, kind = "error") => {
  const m = $(id);
  m.textContent = text;
  m.className = `msg ${kind}${text ? "" : " hidden"}`;
};

// Todo se guarda solo mientras la pestaña esté abierta.
let adminKey = sessionStorage.getItem("adminKey") || "";
let session = JSON.parse(sessionStorage.getItem("org") || "null"); // evento abierto: { slug, password }
const org = (action, payload = {}) => callApi(action, { adminKey, ...session, ...payload });

/** Cierra el evento abierto y vuelve a "Abrir mi evento". */
function logout() {
  sessionStorage.removeItem("org");
  session = null;
  $("open-pass").value = "";
  show(adminKey ? "view-start" : "view-login");
}

/** Sale del panel por completo. */
function logoutAll() {
  sessionStorage.removeItem("adminKey");
  adminKey = "";
  logout();
}

async function guard(fn) {
  try {
    return await fn();
  } catch (err) {
    if (/clave de administrador/i.test(err.message)) logoutAll();
    else if (/contraseña incorrect/i.test(err.message)) logout();
    throw err;
  }
}

// ---------- Entrar al panel ----------
$("view-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter;
  msg("login-msg", "");
  setBusy(btn, true, "Entrando…");
  try {
    const key = $("admin-key").value;
    await callApi("admin-login", { adminKey: key });
    adminKey = key;
    sessionStorage.setItem("adminKey", adminKey);
    $("admin-key").value = "";
    show("view-start");
  } catch (err) {
    msg("login-msg", err.message);
  } finally {
    setBusy(btn, false, "Entrar");
  }
});
$("logout-all").addEventListener("click", logoutAll);

/** Acepta el enlace completo (…?e=codigo) o solo el código. */
function parseSlug(input) {
  const v = input.trim();
  try {
    const e = new URL(v).searchParams.get("e");
    if (e) return e;
  } catch { /* no es URL */ }
  return v.replace(/^.*[?&]e=/, "").split(/[&#\s]/)[0];
}

// ---------- Abrir mi evento ----------
$("open-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter;
  msg("open-msg", "");
  setBusy(btn, true, "Abriendo…");
  try {
    const attempt = { slug: parseSlug($("open-slug").value), password: $("open-pass").value };
    const data = await guard(() => callApi("org-event-status", { adminKey, ...attempt }));
    session = attempt;
    sessionStorage.setItem("org", JSON.stringify(session));
    render(data);
  } catch (err) {
    msg("open-msg", err.message);
  } finally {
    setBusy(btn, false, "Abrir");
  }
});
$("logout").addEventListener("click", logout);

// ---------- Crear evento ----------
$("create-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter;
  msg("create-msg", "");
  setBusy(btn, true, "Creando…");
  try {
    const password = $("ev-pass").value;
    const { event } = await guard(() => callApi("create-event", {
      adminKey,
      name: $("ev-name").value,
      price_text: $("ev-price").value,
      suggestions_count: Number($("ev-count").value),
      exchange_date: $("ev-date").value || null,
      password,
    }));
    ev.target.reset();
    $("ev-count").value = 3;
    $("create-box").open = false;
    session = { slug: event.slug, password };
    sessionStorage.setItem("org", JSON.stringify(session));
    await refresh();
  } catch (err) {
    msg("create-msg", err.message);
  } finally {
    setBusy(btn, false, "Crear evento");
  }
});

// ---------- Detalle del evento ----------
const shareLink = (slug) => new URL(`index.html?e=${encodeURIComponent(slug)}`, location.href).href;

function fact(k, v) {
  return el("div", { class: "fact" }, el("div", { class: "k" }, k), el("div", { class: "v" }, v));
}

async function refresh() {
  render(await guard(() => org("org-event-status")));
}

function render({ event, participants }) {
  msg("draw-msg", "");
  const drawn = event.status === "drawn";
  $("d-name").textContent = event.name;
  $("d-status").textContent = drawn ? "Sorteado" : "Inscripciones abiertas";
  $("d-status").className = `badge${drawn ? " drawn" : ""}`;
  $("d-facts").replaceChildren(
    fact("Precio", event.price_text),
    fact("Ideas", String(event.suggestions_count)),
    ...(event.exchange_date ? [fact("Fecha", formatDate(event.exchange_date))] : []),
    fact("Inscritos", String(participants.length)),
  );
  $("d-link").value = shareLink(event.slug);

  $("d-empty").classList.toggle("hidden", participants.length > 0);
  $("d-participants").replaceChildren(...participants.map((p) => {
    let action;
    if (!drawn) {
      action = el("button", { class: "link small", type: "button", onclick: () => removeParticipant(p) }, "Quitar");
    } else if (p.emailed) {
      action = el("span", { class: "badge" }, "✉ Enviado");
    } else {
      action = el("span", {},
        el("span", { class: "badge fail" }, "No enviado"), " ",
        el("button", { class: "secondary small", type: "button", onclick: (e) => resend(p, e.target) }, "Reenviar"));
    }
    return el("li", {},
      el("div", {}, el("strong", {}, p.name), el("div", { class: "sub" }, p.email)),
      action);
  }));

  const btn = $("draw-btn");
  btn.classList.toggle("hidden", drawn);
  btn.disabled = participants.length < 3;
  $("draw-help").classList.toggle("hidden", drawn);
  if (!drawn && participants.length < 3) msg("draw-msg", "Se necesitan al menos 3 participantes.", "error");
  if (drawn) {
    const ok = participants.filter((p) => p.emailed).length;
    msg("draw-msg", `Sorteo realizado. Correos enviados: ${ok} de ${participants.length}.`,
      ok === participants.length ? "ok" : "error");
  }
  show("view-detail");
}

async function removeParticipant(p) {
  if (!confirm(`¿Quitar a ${p.name} del sorteo?`)) return;
  try {
    await guard(() => org("org-remove-participant", { participantId: p.id }));
  } catch (err) {
    alert(err.message);
  }
  await refresh().catch(() => {});
}

async function resend(p, button) {
  setBusy(button, true, "Enviando…");
  try {
    const { sent } = await guard(() => org("org-resend", { participantId: p.id }));
    if (!sent) alert(`No se pudo enviar el correo a ${p.email}. Revisa la dirección o la configuración de Gmail.`);
  } catch (err) {
    alert(err.message);
  }
  await refresh().catch(() => {});
}

$("draw-btn").addEventListener("click", async () => {
  if (!confirm("¿Hacer el sorteo ahora? Se cerrarán las inscripciones y no se puede repetir.")) return;
  const btn = $("draw-btn");
  setBusy(btn, true, "Sorteando y enviando correos…");
  let error = null;
  try {
    await guard(() => org("org-draw"));
  } catch (err) {
    error = err.message;
  }
  setBusy(btn, false, "Hacer sorteo 🎲");
  await refresh().catch(() => {});
  if (error) msg("draw-msg", error);
});

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("d-link").value).catch(() => $("d-link").select());
  $("copy").textContent = "¡Copiado!";
  setTimeout(() => ($("copy").textContent = "Copiar"), 1500);
});
$("refresh").addEventListener("click", () => refresh().catch((err) => msg("draw-msg", err.message)));

// ---------- Inicio ----------
const preset = new URLSearchParams(location.search).get("e");
if (preset) $("open-slug").value = preset;
if (!adminKey) show("view-login");
else if (session) refresh().catch(() => logout());
else show("view-start");
