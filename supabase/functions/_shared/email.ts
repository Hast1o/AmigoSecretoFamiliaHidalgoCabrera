export type EmailMsg = { subject: string; html: string; text: string };
export type Mailer = (to: string, msg: EmailMsg) => Promise<void>;

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export function formatDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function renderAssignmentEmail(d: {
  eventName: string;
  giverName: string;
  receiverName: string;
  priceText: string;
  exchangeDate: string | null;
  ideas: string[];
}): EmailMsg {
  const e = escapeHtml;
  const subject = `🎁 Tu amigo invisible — ${d.eventName}`;
  const fecha = d.exchangeDate ? formatDate(d.exchangeDate) : null;
  const html = `<!DOCTYPE html><html><body style="margin:0;background:#f7f1e6;font-family:Georgia,serif;color:#2b2b2b">
<div style="max-width:520px;margin:0 auto;padding:28px 22px">
  <p style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#1f5f45;margin:0">${e(d.eventName)}</p>
  <h1 style="font-size:24px;margin:8px 0 20px">Hola ${e(d.giverName)} 🎄</h1>
  <p style="margin:0 0 6px">Te tocó regalarle a:</p>
  <p style="font-size:30px;font-weight:bold;color:#a8322d;margin:0 0 20px">${e(d.receiverName)}</p>
  <p style="margin:0 0 4px"><strong>Precio:</strong> ${e(d.priceText)}</p>
  ${fecha ? `<p style="margin:0 0 4px"><strong>Fecha:</strong> ${fecha}</p>` : ""}
  <p style="margin:20px 0 6px"><strong>Sus ideas de regalo:</strong></p>
  <ol style="margin:0 0 20px;padding-left:22px">${d.ideas.map((i) => `<li style="margin-bottom:4px">${e(i)}</li>`).join("")}</ol>
  <p style="font-style:italic;color:#555">¡Guarda el secreto! 🤫</p>
</div></body></html>`;
  const text = [
    `Hola ${d.giverName}`,
    ``,
    `Te tocó regalarle a: ${d.receiverName}`,
    `Precio: ${d.priceText}`,
    ...(fecha ? [`Fecha: ${fecha}`] : []),
    ``,
    `Sus ideas de regalo:`,
    ...d.ideas.map((i, k) => `${k + 1}. ${i}`),
    ``,
    `¡Guarda el secreto! 🤫`,
  ].join("\n");
  return { subject, html, text };
}

export function gmailMailer(): Mailer {
  const user = Deno.env.get("GMAIL_USER");
  const pass = Deno.env.get("GMAIL_APP_PASSWORD");
  if (!user || !pass) throw new Error("Faltan GMAIL_USER / GMAIL_APP_PASSWORD");
  let transporter: { sendMail: (o: unknown) => Promise<unknown> } | null = null;
  return async (to, msg) => {
    if (!transporter) {
      const nodemailer = (await import("npm:nodemailer@6.9.16")).default;
      transporter = nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
    }
    await transporter!.sendMail({ from: `Amigo Invisible <${user}>`, to, ...msg });
  };
}
