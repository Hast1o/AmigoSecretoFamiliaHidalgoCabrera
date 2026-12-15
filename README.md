# 🎁 Amigo Invisible — Familia Hidalgo Cabrera

Página para organizar el amigo invisible:

1. El administrador crea un evento (precio, nº de ideas por persona, fecha y contraseña).
2. Cada familiar abre el enlace, pone la contraseña y escribe su nombre, correo e ideas.
3. El administrador hace el sorteo y **a cada uno le llega un correo** con su amigo invisible y sus ideas.

Las parejas se sortean y guardan en el servidor: **nadie puede verlas, ni siquiera el administrador.**

- `index.html` — página para la familia (`index.html?e=<evento>`).
- `admin.html` — panel del administrador.
- `supabase/` — base de datos y la función `api` (sorteo y correos).

## Configuración (una sola vez)

### 1. Contraseña de aplicación de Gmail
1. En la cuenta de Gmail que enviará los correos, activa la **verificación en 2 pasos**.
2. Ve a <https://myaccount.google.com/apppasswords>, crea una contraseña (nombre: "Amigo Invisible")
   y copia las 16 letras.

### 2. Secretos
```bash
cp supabase/.env.example supabase/.env   # y rellénalo
```

### 3. Supabase
Con tu proyecto creado en <https://supabase.com>:
```bash
npx supabase login
npx supabase link --project-ref <TU_PROJECT_REF>
npx supabase db push --remote                          # crea las tablas (sin --remote apunta a Docker local)
npx supabase secrets set --env-file supabase/.env      # sube ADMIN_KEY y Gmail
npx supabase functions deploy api                      # publica la función
```

### 4. Datos públicos en la página
En `js/config.js` pon la **Project URL** y la **anon / publishable key**
(Supabase → Project Settings → API). Son públicas; **nunca** pongas la `service_role` key.

### 5. Publicar la página
GitHub → Settings → Pages → *Deploy from a branch* → `main` / `(root)`.
La página quedará en `https://<usuario>.github.io/AmigoSecretoFamiliaHidalgoCabrera/`.

## Uso
1. Abre `…/admin.html`, entra con la `ADMIN_KEY` → **Crear evento nuevo** y ponle una contraseña.
   La misma contraseña sirve para que la familia se inscriba y para que tú administres el evento.
2. Copia el enlace y mándalo a la familia junto con la contraseña.
3. Tú también te inscribes desde el enlace, como uno más.
4. Para volver: `…/admin.html` → `ADMIN_KEY` → **Abrir mi evento** con el enlace y la contraseña del evento.
5. Cuando estén todos, pulsa **Hacer sorteo**. Si algún correo falla, usa **Reenviar**.

Cada organizador solo ve **su** evento: no hay lista de eventos. Si le pasas la app a un amigo,
dale la `ADMIN_KEY` para que cree el suyo con su propia contraseña; no podrá abrir el tuyo sin la tuya.
Tu familia tiene la contraseña del evento pero no la `ADMIN_KEY`, así que tampoco puede entrar al panel.

Prueba primero con 3–4 correos tuyos antes de usarlo con la familia.

## Desarrollo
```bash
npx -y deno test supabase/functions/   # pruebas del sorteo, correo y API
npx -y serve .                          # servir la página en local
```
