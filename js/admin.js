import { callApi, el, formatDate, setBusy } from "./api.js";

const $ = (id) => document.getElementById(id);
const views = ["view-login", "view-events", "view-detail"];
const show = (id) => views.forEach((v) => $(v).classList.toggle("hidden", v !== id));
const msg = (id, text, kind = "error") => {
  const m = $(id);
  m.textContent = text;
  m.className = `msg ${kind}${text ? "" : " hidden"}`;
};

let adminKey = sessionStorage.getItem("adminKey") || "";
let currentId = null;
const admin = (action, payload = {}) => callApi(action, { adminKey, ...payload });

function logout() {
  sessionStorage.removeItem("adminKey");
  adminKey = "";
  show("view-login");
}

async function guard(fn) {
  try {
    return await fn();
  } catch (err) {
    if (/administrador incorrecta/i.test(err.message)) logout();
    throw err;
  }
}

// ---------- Login ----------
$("view-login").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  msg("login-msg", "");
  adminKey = $("admin-key").value;
  try {
    await callApi("admin-login", { adminKey });
    sessionStorage.setItem("adminKey", adminKey);
    await loadEvents();
  } catch (err) {
    msg("login-msg", err.message);
  }
});
$("logout").addEventListener("click", logout);

// ---------- Eventos ----------
async function loadEvents() {
  const { events } = await guard(() => admin("admin-list-events"));
  $("events-empty").classList.toggle("hidden", events.length > 0);
  $("events-list").replaceChildren(...events.map((e) =>
    el("li", { class: "event-item", onclick: () => openEvent(e.id) },
      el("div", {},
        el("h3", {}, e.name),
        el("div", { class: "sub" }, `${e.participant_count} inscritos · ${e.price_text}`)),
      el("span", { class: `badge${e.status === "drawn" ? " drawn" : ""}` },
        e.status === "drawn" ? "Sorteado" : "Abierto"))
  ));
  show("view-events");
}

$("create-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter;
  msg("create-msg", "");
  setBusy(btn, true, "Creando…");
  try {
    const { event } = await guard(() => admin("admin-create-event", {
      name: $("ev-name").value,
      price_text: $("ev-price").value,
      suggestions_count: Number($("ev-count").value),
      exchange_date: $("ev-date").value || null,
      password: $("ev-pass").value,
    }));
    ev.target.reset();
    $("ev-count").value = 3;
    await openEvent(event.id);
  } catch (err) {
    msg("create-msg", err.message);
  } finally {
    setBusy(btn, false, "Crear evento");
  }
});

// ---------- Detalle ----------
const shareLink = (slug) => new URL(`index.html?e=${encodeURIComponent(slug)}`, location.href).href;

function fact(k, v) {
  return el("div", { class: "fact" }, el("div", { class: "k" }, k), el("div", { class: "v" }, v));
}

async function openEvent(id) {
  currentId = id;
  msg("draw-msg", "");
  const { event, participants } = await guard(() => admin("admin-event-status", { eventId: id }));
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
    msg("draw-msg", `Sorteo realizado. Correos enviados: ${ok} de ${participants.length}.`, ok === participants.length ? "ok" : "error");
  }
  show("view-detail");
}

async function removeParticipant(p) {
  if (!confirm(`¿Quitar a ${p.name} del sorteo?`)) return;
  try {
    await guard(() => admin("admin-remove-participant", { participantId: p.id }));
  } catch (err) {
    alert(err.message);
  }
  await openEvent(currentId);
}

async function resend(p, button) {
  setBusy(button, true, "Enviando…");
  try {
    const { sent } = await guard(() => admin("admin-resend", { participantId: p.id }));
    if (!sent) alert(`No se pudo enviar el correo a ${p.email}. Revisa la dirección o la configuración de Gmail.`);
  } catch (err) {
    alert(err.message);
  }
  await openEvent(currentId);
}

$("draw-btn").addEventListener("click", async () => {
  if (!confirm("¿Hacer el sorteo ahora? Se cerrarán las inscripciones y no se puede repetir.")) return;
  const btn = $("draw-btn");
  setBusy(btn, true, "Sorteando y enviando correos…");
  let error = null;
  try {
    await guard(() => admin("admin-draw", { eventId: currentId }));
  } catch (err) {
    error = err.message;
  }
  setBusy(btn, false, "Hacer sorteo 🎲");
  await openEvent(currentId).catch(() => {});
  if (error) msg("draw-msg", error);
});

$("copy").addEventListener("click", async () => {
  await navigator.clipboard.writeText($("d-link").value).catch(() => $("d-link").select());
  $("copy").textContent = "¡Copiado!";
  setTimeout(() => ($("copy").textContent = "Copiar"), 1500);
});
$("refresh").addEventListener("click", () => openEvent(currentId));
$("back").addEventListener("click", () => loadEvents());

// ---------- Inicio ----------
if (adminKey) loadEvents().catch(() => show("view-login"));
else show("view-login");
