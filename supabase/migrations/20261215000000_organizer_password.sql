-- Cada evento tiene su propia contraseña de organizador para administrarlo.
-- Los eventos creados antes de este cambio quedan sin ella y no se pueden administrar.
alter table public.events add column if not exists admin_password_hash text;
