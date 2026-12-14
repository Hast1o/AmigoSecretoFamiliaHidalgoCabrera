# Amigo Invisible Familiar — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Página estática (GitHub Pages) + Supabase para gestionar eventos de amigo invisible, con sorteo en servidor y correos por Gmail, sin que nadie (ni el admin) pueda ver las parejas.

**Architecture:** El navegador solo habla con **una** Edge Function `api` (acción en el cuerpo JSON). La función usa la service_role; todas las tablas tienen RLS sin políticas para `anon`. La lógica pura (sorteo, hash de contraseña, validación, plantilla de correo) vive en `supabase/functions/_shared/` con pruebas Deno. El sorteo se persiste mediante una función SQL transaccional.

**Tech Stack:** HTML/CSS/JS sin framework; Supabase Postgres + Edge Functions (Deno/TypeScript); `npm:nodemailer` para Gmail SMTP; pruebas con `deno test`. Herramientas vía `npx supabase` y `npx -y deno` (no hay Deno ni Supabase CLI instalados globalmente).

**Spec:** `docs/superpowers/specs/2026-12-13-amigo-invisible-design.md`

## Global Constraints

- Todo texto visible al usuario y los correos en **español**.
- Diseño usable en móvil (viewport meta, una columna, inputs ≥16px).
- Secretos solo en Supabase secrets: `ADMIN_KEY`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`. Nunca en el repo. El frontend solo lleva `SUPABASE_URL` y la anon key (públicas).
- Ninguna respuesta de la API contiene `receiver`/asignaciones. Ni la de admin.
- Mínimo **3** participantes para sortear; nadie se saca a sí mismo; sin exclusiones.
- Sin re-sorteo.
- Desviación consciente del spec: una sola función `api` con campo `action` en lugar de varias funciones (mismo comportamiento, un solo despliegue).

## Review Focus

1. Doble clic / dos peticiones simultáneas de "Hacer sorteo" → solo una asigna y envía; la otra recibe "ya sorteado". (Task 1 SQL guard + Task 4 test)
2. Mismo correo con distinta mayúscula/espacios → actualiza al mismo participante, no duplica. (Task 2 `normalizeEmail` test + índice único Task 1)
3. Ideas vacías, solo espacios, o menos/más de N → rechazado con mensaje claro. (Task 2 test)
4. Nombres/ideas con `<script>` o `&` → escapados en correo y en páginas. (Task 3 test; Task 5/6 usan `textContent`)
5. Gmail falla para un participante → los demás se envían igual; el fallido queda con `emailed_at` nulo y se puede reenviar. (Task 4 test con mailer falso)

---

### Task 1: Esquema de base de datos

**Files:**
- Create: `supabase/config.toml` (vía `npx supabase init`)
- Create: `supabase/migrations/20261213000000_init.sql`

**Interfaces:**
- Produces: tablas `events`, `participants`, `assignments` y función `perform_draw(p_event_id uuid, p_pairs jsonb) returns boolean`.

- [ ] **Step 1:** `npx supabase init` en la raíz (acepta valores por defecto, sin VS Code settings).
- [ ] **Step 2:** Escribir la migración:
  - `events(id uuid pk default gen_random_uuid(), slug text unique not null, name text not null, price_text text not null, suggestions_count int not null check (between 1 and 10), exchange_date date null, password_hash text not null, status text not null default 'open' check in ('open','drawn'), created_at timestamptz default now(), drawn_at timestamptz)`
  - `participants(id uuid pk, event_id uuid fk on delete cascade, name text not null, email text not null, ideas text[] not null, created_at, updated_at)` + `unique index on (event_id, lower(email))`
  - `assignments(event_id uuid fk cascade, giver_id uuid fk participants cascade, receiver_id uuid fk participants, emailed_at timestamptz, email_error text, primary key(event_id, giver_id))`
  - `alter table ... enable row level security` en las tres; **sin** políticas; `revoke all ... from anon, authenticated`.
  - `perform_draw`: `security definer`, en una sola sentencia transaccional: `update events set status='drawn', drawn_at=now() where id=p_event_id and status='open'`; si no afectó filas → `return false`; si sí → insertar filas desde `jsonb_to_recordset(p_pairs) as (giver_id uuid, receiver_id uuid)` y `return true`. `revoke execute ... from anon, authenticated`.
- [ ] **Step 3:** Si Docker está disponible, `npx supabase db reset` debe terminar sin error. Si no, validar en el proyecto remoto en Task 7.
- [ ] **Step 4:** Commit `feat: esquema de base de datos`.

### Task 2: Lógica pura — sorteo, contraseñas, validación

**Files:**
- Create: `supabase/functions/_shared/draw.ts`, `password.ts`, `validate.ts`
- Test: `supabase/functions/_shared/draw.test.ts`, `password.test.ts`, `validate.test.ts`

**Interfaces:**
- Produces:
  - `drawPairs(ids: string[], rand?: (n: number) => number): { giver_id: string; receiver_id: string }[]` — `rand(n)` devuelve entero en `[0,n)`; por defecto `crypto.getRandomValues`.
  - `hashPassword(pw: string): Promise<string>` / `verifyPassword(pw: string, stored: string): Promise<boolean>` — PBKDF2-SHA256 WebCrypto, 100000 iteraciones, salt 16 bytes, formato `pbkdf2$100000$<saltB64>$<hashB64>`; comparación en tiempo constante.
  - `normalizeEmail(s: string): string` (trim + lowercase)
  - `validateJoin(input: { name: unknown; email: unknown; ideas: unknown }, n: number): { ok: true; value: { name: string; email: string; ideas: string[] } } | { ok: false; error: string }` — name 1–60 chars tras trim; email regex simple `^[^\s@]+@[^\s@]+\.[^\s@]+$`; exactamente `n` ideas, cada una 1–200 chars tras trim.
  - `validateEvent(input): { ok: true; value: { name; price_text; suggestions_count; exchange_date: string|null; password } } | { ok:false; error }` — password ≥4 chars, suggestions_count entero 1–10.

- [ ] **Step 1: Pruebas que fallan**
  - `drawPairs` con 3, 4, 10 y 50 ids (100 repeticiones cada uno): cada id aparece una vez como giver y una como receiver; ningún `giver_id === receiver_id`; siguiendo receptores desde el primero se recorre un ciclo de longitud `ids.length`.
  - `drawPairs(["a","b"])` lanza `Error` con mensaje "Se necesitan al menos 3 participantes".
  - `verifyPassword("navidad", await hashPassword("navidad")) === true`; con `"Navidad"` → false; dos hashes de la misma clave difieren.
  - `normalizeEmail("  Ana@Mail.COM ") === "ana@mail.com"`.
  - `validateJoin` con `n=3`: ideas `["a","b"]` → error; `["a"," ","c"]` → error; `["a","b","c","d"]` → error; email `"ana"` → error; válido → `ideas` recortadas y email normalizado.
- [ ] **Step 2:** `npx -y deno test supabase/functions/_shared/` → FAIL (módulos inexistentes).
- [ ] **Step 3:** Implementar. `drawPairs`: barajar una copia con Fisher-Yates (`j = rand(i + 1)`) y formar un anillo: `giver_id: a[k], receiver_id: a[(k+1) % a.length]`. Esto da un único ciclo aleatorio (equivalente a Sattolo) y garantiza que nadie se toca a sí mismo.
- [ ] **Step 4:** `npx -y deno test supabase/functions/_shared/` → PASS.
- [ ] **Step 5:** Commit `feat: lógica de sorteo, contraseñas y validación`.

### Task 3: Plantilla y envío de correo

**Files:**
- Create: `supabase/functions/_shared/email.ts`
- Test: `supabase/functions/_shared/email.test.ts`

**Interfaces:**
- Produces:
  - `escapeHtml(s: string): string`
  - `renderAssignmentEmail(d: { eventName: string; giverName: string; receiverName: string; priceText: string; exchangeDate: string | null; ideas: string[] }): { subject: string; html: string; text: string }` — subject exacto `🎁 Tu amigo invisible — ${eventName}`. Cuerpo: "Hola {giver}", "Te tocó: {receiver}", "Precio: {price}", "Fecha: {dd/mm/aaaa}" (omitida si null), lista de ideas, "¡Guarda el secreto! 🤫".
  - `type Mailer = (to: string, msg: { subject: string; html: string; text: string }) => Promise<void>`
  - `gmailMailer(): Mailer` — `npm:nodemailer@6`, `service: "gmail"`, auth con `GMAIL_USER`/`GMAIL_APP_PASSWORD`, `from: "Amigo Invisible <GMAIL_USER>"`.

- [ ] **Step 1: Pruebas que fallan:** subject exacto; html contiene receptor e ideas; `receiverName: "<b>x</b>"` produce `&lt;b&gt;x&lt;/b&gt;` y no `<b>x</b>`; fecha `"2026-12-24"` aparece como `24/12/2026`; con `exchangeDate: null` no aparece "Fecha".
- [ ] **Step 2:** `npx -y deno test supabase/functions/_shared/email.test.ts` → FAIL.
- [ ] **Step 3:** Implementar (sin probar `gmailMailer`, se prueba en Task 7).
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `feat: plantilla de correo y envío por Gmail`.

### Task 4: Edge Function `api`

**Files:**
- Create: `supabase/functions/api/index.ts` (servidor: CORS + `Deno.serve`)
- Create: `supabase/functions/api/handlers.ts` (lógica con dependencias inyectadas)
- Test: `supabase/functions/api/handlers.test.ts`

**Interfaces:**
- Consumes: Task 1 (tablas, `perform_draw`), Task 2, Task 3.
- Produces — contrato HTTP: `POST {SUPABASE_URL}/functions/v1/api`, headers `apikey` y `Authorization: Bearer <anon>`, cuerpo JSON `{ action, ... }`, respuesta `{ ok: true, ...data }` o `{ ok: false, error: string }` con status 400/401/404/409. Acciones:
  - `event-info {slug, password}` → `{ event: { name, price_text, suggestions_count, exchange_date, status, participant_count } }`
  - `join {slug, password, name, email, ideas}` → `{ updated: boolean }`; 409 "El sorteo ya se realizó" si `drawn`.
  - `admin-list-events {adminKey}` → `{ events: [{ id, slug, name, status, participant_count, created_at }] }`
  - `admin-create-event {adminKey, name, price_text, suggestions_count, exchange_date, password}` → `{ event: { id, slug } }` — slug = nombre en minúsculas sin acentos/espacios + `-` + 4 chars aleatorios.
  - `admin-event-status {adminKey, eventId}` → `{ event, participants: [{ id, name, email, ideas_complete: boolean, emailed: boolean|null }] }` — `emailed` viene de `assignments.emailed_at is not null` por giver; **nunca** receiver ni ideas de otros.
  - `admin-remove-participant {adminKey, participantId}` → `{}`; 409 si el evento está sorteado.
  - `admin-draw {adminKey, eventId}` → `{ sent: number, failed: number }`; 400 si <3; 409 si `perform_draw` devuelve false.
  - `admin-resend {adminKey, participantId}` → `{ sent: boolean }`.
  - `handle(req: { action: string; [k: string]: unknown }, deps: { db: SupabaseClient; mailer: Mailer; adminKey: string }): Promise<{ status: number; body: unknown }>`
- Admin key comparada en tiempo constante; si falla → 401 "Clave de administrador incorrecta". Contraseña de evento incorrecta → 401 "Contraseña incorrecta" (mismo mensaje si el slug no existe).

- [ ] **Step 1: Pruebas que fallan** (con un `db` falso en memoria que implemente las consultas usadas, o — si Docker está disponible — contra `npx supabase start` local; elige el falso si no hay Docker):
  - `admin-draw` con 3 participantes y mailer falso → `{sent:3, failed:0}`, mailer llamado 3 veces, nadie recibe su propio nombre.
  - Segunda llamada a `admin-draw` → status 409.
  - Mailer que falla para un correo → `{sent:2, failed:1}` y ese participante tiene `emailed:false` en `admin-event-status`; `admin-resend` con mailer bueno → `{sent:true}`.
  - JSON de cada respuesta de admin no contiene la cadena `receiver` ni nombres de receptores.
  - `join` con `"Ana@x.com"` y luego `" ana@x.com "` → segundo devuelve `updated:true` y hay 1 participante.
  - `join` tras sorteo → 409; `adminKey` incorrecta → 401.
- [ ] **Step 2:** `npx -y deno test supabase/functions/api/` → FAIL.
- [ ] **Step 3:** Implementar `handlers.ts` e `index.ts` (CORS `*`, responde a `OPTIONS`, lee secretos de `Deno.env`). En `admin-draw`: validar ≥3 → `drawPairs` → `rpc('perform_draw')` → enviar correos secuencialmente con `try/catch` por persona actualizando `emailed_at`/`email_error`.
- [ ] **Step 4:** Mismo comando → PASS.
- [ ] **Step 5:** Commit `feat: edge function api`.

### Task 5: Página de participantes

**Files:**
- Create: `index.html`, `css/styles.css`, `js/config.js`, `js/api.js`, `js/join.js`

**Interfaces:**
- Consumes: contrato HTTP de Task 4.
- Produces: `js/config.js` exporta `SUPABASE_URL`, `SUPABASE_ANON_KEY` (placeholders `"REEMPLAZAR"` hasta Task 7). `js/api.js` exporta `callApi(action: string, payload: object): Promise<object>` que lanza `Error(error)` si `ok:false`.

- [ ] **Step 1:** `index.html?e=<slug>`: sin `e` → mensaje "Pide el enlace del evento a quien lo organiza". Paso 1: contraseña → `event-info`. Paso 2: muestra nombre, precio, fecha, inscritos y un formulario con nombre, correo y `suggestions_count` campos de idea → `join` → "¡Listo! Te avisaremos por correo cuando se haga el sorteo" (o "Tus ideas se actualizaron"). Si `status==='drawn'` → "El sorteo ya se hizo, revisa tu correo 🎁". Todo texto dinámico con `textContent`. Estilo navideño sobrio (rojo/verde/crema), móvil primero.
- [ ] **Step 2:** Verificar abriendo con `npx -y serve .` y la API ya desplegada (o tras Task 7); errores de red muestran "No se pudo conectar, inténtalo de nuevo".
- [ ] **Step 3:** Commit `feat: página para unirse al evento`.

### Task 6: Página de administración

**Files:**
- Create: `admin.html`, `js/admin.js`

**Interfaces:**
- Consumes: `callApi` (Task 5), acciones admin (Task 4).

- [ ] **Step 1:** Login con clave de admin (guardada en `sessionStorage` key `adminKey`; botón "Salir" la borra). Lista de eventos (`admin-list-events`). Formulario crear evento (nombre, precio, nº sugerencias 1–10 por defecto 3, fecha opcional, contraseña). Detalle: enlace para compartir `${location.origin}${location.pathname.replace('admin.html','')}index.html?e=<slug>` con botón "Copiar", tabla de inscritos (nombre, correo, ✔ ideas) con "Quitar" (con `confirm`) mientras esté abierto; botón "Hacer sorteo" deshabilitado si <3, con `confirm("¿Hacer el sorteo? No se puede repetir.")`, que se deshabilita al pulsarlo; tras sorteo muestra "Enviados X, fallidos Y" y por persona estado de correo con "Reenviar".
- [ ] **Step 2:** Verificar en navegador contra la API desplegada.
- [ ] **Step 3:** Commit `feat: panel de administración`.

### Task 7: Despliegue y prueba de extremo a extremo

**Files:**
- Modify: `js/config.js` (URL y anon key reales)
- Create: `README.md` (pasos de configuración en español)

- [ ] **Step 1:** El usuario crea el proyecto Supabase (o autoriza el MCP de Supabase) y la contraseña de aplicación de Gmail. Pedirle: project ref, anon key, y que ejecute `npx supabase secrets set ADMIN_KEY=... GMAIL_USER=... GMAIL_APP_PASSWORD=...` (los secretos no pasan por Claude).
- [ ] **Step 2:** `npx supabase link --project-ref <ref>`, `npx supabase db push`, `npx supabase functions deploy api --no-verify-jwt`.
- [ ] **Step 3:** Comprobar que la anon key no puede leer tablas: `curl "$URL/rest/v1/assignments?select=*" -H "apikey: $ANON"` → error de permisos o `[]`.
- [ ] **Step 4:** Activar GitHub Pages (rama `main`, raíz) tras push autorizado por el usuario.
- [ ] **Step 5:** Prueba E2E con 3–4 correos del usuario: crear evento, inscribir, sortear, confirmar que llegan los correos y que nadie se tiene a sí mismo.
- [ ] **Step 6:** README con: configurar Supabase, contraseña de aplicación Gmail, secretos, despliegue, cómo crear un evento. Commit `docs: guía de configuración`.
