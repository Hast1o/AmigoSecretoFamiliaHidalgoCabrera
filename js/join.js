import { callApi, el, formatDate, setBusy } from "./api.js";

const $ = (id) => document.getElementById(id);
const slug = new URLSearchParams(location.search).get("e");
const steps = ["no-event", "step-password", "step-join", "step-done", "step-drawn"];
const show = (id) => steps.forEach((s) => $(s).classList.toggle("hidden", s !== id));
const showMsg = (id, text) => { $(id).textContent = text; $(id).classList.toggle("hidden", !text); };

let password = "";
let event = null;

function fact(k, v) {
  return el("div", { class: "fact" }, el("div", { class: "k" }, k), el("div", { class: "v" }, v));
}

function renderEvent() {
  $("title").textContent = event.name;
  document.title = `${event.name} · Amigo Invisible`;
  $("event-name").textContent = "Detalles del intercambio";
  $("facts").replaceChildren(
    fact("Precio", event.price_text),
    ...(event.exchange_date ? [fact("Fecha", formatDate(event.exchange_date))] : []),
    fact("Inscritos", String(event.participant_count)),
  );
  const n = event.suggestions_count;
  $("ideas-hint").textContent = `— escribe ${n} ${n === 1 ? "idea" : "ideas"}`;
  $("ideas").replaceChildren(
    ...Array.from({ length: n }, (_, i) =>
      el("div", { class: "idea" },
        el("span", { class: "n" }, String(i + 1)),
        el("input", { name: "idea", maxlength: "200", required: true, "aria-label": `Idea ${i + 1}` }))),
  );
}

$("step-password").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = ev.submitter;
  showMsg("password-msg", "");
  setBusy(btn, true, "Entrando…");
  try {
    password = $("password").value;
    event = (await callApi("event-info", { slug, password })).event;
    renderEvent();
    show(event.status === "drawn" ? "step-drawn" : "step-join");
  } catch (err) {
    showMsg("password-msg", err.message);
  } finally {
    setBusy(btn, false, "Entrar");
  }
});

$("join-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const btn = $("join-btn");
  showMsg("join-msg", "");
  setBusy(btn, true, "Guardando…");
  try {
    const ideas = [...document.querySelectorAll('input[name="idea"]')].map((i) => i.value);
    const { updated } = await callApi("join", {
      slug, password, name: $("name").value, email: $("email").value, ideas,
    });
    $("done-title").textContent = updated ? "¡Tus ideas se actualizaron!" : "¡Listo, estás dentro!";
    show("step-done");
    window.scrollTo({ top: 0, behavior: "smooth" });
  } catch (err) {
    if (/sorteo ya se realizó/i.test(err.message)) show("step-drawn");
    else showMsg("join-msg", err.message);
  } finally {
    setBusy(btn, false, "Unirme al sorteo 🎁");
  }
});

$("edit-again").addEventListener("click", () => show("step-join"));

show(slug ? "step-password" : "no-event");
