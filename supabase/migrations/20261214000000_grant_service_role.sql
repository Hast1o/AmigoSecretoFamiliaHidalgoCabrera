-- Los proyectos nuevos de Supabase no dan permisos automáticos sobre tablas
-- creadas por SQL, y `revoke ... from public` quitó la ejecución de perform_draw.
-- La función `api` usa service_role: darle acceso explícito (solo a ella).
grant usage on schema public to service_role;
grant select, insert, update, delete on public.events, public.participants, public.assignments to service_role;
grant execute on function public.perform_draw(uuid, jsonb) to service_role;
