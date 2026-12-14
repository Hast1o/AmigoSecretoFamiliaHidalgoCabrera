# Amigo Invisible Familiar — Diseño

Fecha: 2026-12-13

## Intención

Una página web para jugar al amigo invisible con la familia. El administrador
(que **también participa**) crea un evento con precio, número de sugerencias de
regalo por persona y una contraseña. Cada familiar entra con la contraseña, se
inscribe y deja sus ideas de regalo. El administrador lanza el sorteo y cada
participante recibe por correo a quién le tocó y las ideas de regalo de esa persona.

## Objetivos

- Crear eventos con: nombre, precio sugerido, número de sugerencias (N), fecha
  del intercambio (opcional), contraseña del evento.
- Inscripción de participantes con la contraseña: nombre, correo y exactamente N ideas.
- Sorteo hecho en el servidor; cada uno recibe un correo con su amigo invisible,
  sus ideas, el precio y la fecha.
- **El secreto es inviolable para todos, incluido el administrador**: ninguna
  pantalla, API ni consulta desde el navegador puede revelar las parejas.

## No-objetivos

- WhatsApp (requiere API de pago). Solo correo.
- Cuentas de usuario / login con proveedor.
- Chat, listas de deseos con enlaces de compra, etc.

## Anti-objetivos (sería un fracaso aunque "funcione")

- Que el administrador pueda ver quién le tocó a quién.
- Que alguien se saque a sí mismo.
- Que un correo llegue con la persona o ideas equivocadas.

## Restricciones

- Gratis: GitHub Pages + plan gratuito de Supabase + Gmail SMTP.
- Interfaz en español, usable desde el móvil (la familia entra por el teléfono).
- Sin dominio propio.

## Enfoques considerados

1. **Página estática en GitHub Pages + Supabase (BD + Edge Functions) + Gmail SMTP** — elegido.
   Gratis, sin dominio, el sorteo y los correos ocurren en el servidor.
2. Igual pero con Resend para el correo — descartado: sin dominio propio solo
   permite enviarse a uno mismo.
3. Next.js en Vercel — descartado: más piezas y configuración sin beneficio aquí.
4. (Descartado de entrada) Sorteo en el navegador del admin — el admin podría ver las parejas.

## Diseño

### Arquitectura

- **Frontend**: HTML + CSS + JavaScript sin framework, en la raíz del repo (o
  `/docs`), publicado en GitHub Pages. Llama a Edge Functions con `fetch`.
- **Supabase Postgres**: todas las tablas con RLS activado y **sin políticas para
  `anon`** → el navegador no puede leer ni escribir directamente nada.
- **Supabase Edge Functions** (Deno) usan la `service_role` y son la única puerta:
  - `admin-create-event` — requiere la clave de admin.
  - `admin-list-events` / `admin-event-status` — requiere clave de admin; devuelve
    participantes (nombre, correo, si completó ideas) pero **nunca** asignaciones.
  - `admin-draw` — requiere clave de admin; hace el sorteo y envía correos.
  - `admin-resend` — reenvía el correo a un participante concreto (por si no le llegó),
    sin devolver el contenido al admin.
  - `admin-remove-participant` — antes del sorteo.
  - `join` — contraseña del evento + nombre + correo + ideas → inscribe o actualiza
    (si el correo ya existe en el evento, reemplaza nombre/ideas; solo antes del sorteo).
  - `event-info` — contraseña del evento → nombre, precio, N, fecha, estado, cuántos inscritos.
- **Secretos** (en Supabase, nunca en el repo): `ADMIN_KEY`, `GMAIL_USER`,
  `GMAIL_APP_PASSWORD`.

### Datos

- `events(id, slug, name, price_text, suggestions_count, exchange_date, password_hash, status['open'|'drawn'], created_at, drawn_at)`
- `participants(id, event_id, name, email, ideas text[], created_at, updated_at)` — único (event_id, lower(email)).
- `assignments(event_id, giver_id, receiver_id, emailed_at)` — solo accesible por la service_role.
- Contraseña del evento guardada con hash (bcrypt vía pgcrypto o en la función).

### Sorteo

- Mínimo 3 participantes, todos con N ideas.
- Barajado aleatorio criptográfico y asignación en un solo ciclo (algoritmo de
  Sattolo, mismo resultado) → nadie se saca a sí mismo.
- Se guarda en una transacción, el evento pasa a `drawn`, se cierran inscripciones.
- Luego se envía un correo por participante; se registra `emailed_at`. Si alguno
  falla, el admin ve "N enviados, M fallidos" y puede reintentar con `admin-resend`.
- Repetir el sorteo no está permitido desde la interfaz (evita correos contradictorios).

### Correo

Asunto: "🎁 Tu amigo invisible — {evento}". Cuerpo HTML sencillo: hola {nombre},
te tocó **{receptor}**, precio {precio}, fecha {fecha}, sus ideas (lista). Recordatorio de
guardar el secreto.

### Pantallas

1. **Inicio / Unirse** (`index.html?e=<slug>`): campo de contraseña → muestra datos
   del evento → formulario nombre, correo, N campos de ideas → confirmación.
   Si el evento ya fue sorteado: "El sorteo ya se hizo, revisa tu correo".
2. **Admin** (`admin.html`): campo de clave de admin (guardada en sessionStorage) →
   lista de eventos → crear evento (nombre, precio, N, fecha, contraseña) →
   detalle: enlace para compartir, lista de inscritos con estado, botón quitar,
   botón "Hacer sorteo" con confirmación, y tras el sorteo estado de envío por persona
   con "Reenviar correo".

### Decisiones tomadas por el constructor (Claude), corregibles

- Varios eventos soportados (sirve para años siguientes) — coste mínimo.
- Los participantes pueden corregir sus ideas volviendo a enviar con el mismo correo hasta el sorteo.
- Acceso del admin por una clave secreta única (`ADMIN_KEY`), no por cuenta.
- Sin re-sorteo desde la UI.

### Decidido por el usuario

- Sin exclusiones: a cualquiera le puede tocar cualquiera (excepto a sí mismo).

### Pruebas

- Pruebas unitarias del algoritmo de sorteo (nadie a sí mismo, permutación válida, un solo ciclo).
- Prueba manual de extremo a extremo con 3–4 correos propios antes de usarlo con la familia.

### Lo que queda al constructor

Estilo visual, estructura exacta de archivos, mensajes de error, validación de correos.
