-- 0010 · Límite de 500 prendas por usuaria en la base de datos (QA 13-12-2026)
-- Hasta ahora solo lo comprobaba la API (src/lib/api/garments.ts), con
-- "contar y luego insertar" sin bloqueo: se saltaba insertando directo por
-- PostgREST (RLS solo mira user_id) o con varias subidas a la vez.
--
-- Trigger AFTER INSERT por sentencia (con la tabla de transición, así cuenta
-- también los inserts en lote) que:
-- 1. toma un bloqueo por usuaria hasta el final de la transacción, para que
--    dos inserts simultáneos no cuenten a la vez;
-- 2. cuenta sus prendas (ya incluye las recién insertadas) y, si pasan de 500,
--    aborta la sentencia entera con el código P0001 y el hint 'limit_reached'
--    (la API lo traduce a 409 limit_reached).
-- Las archivadas cuentan (spec: el límite es del armario entero).

create or replace function public.enforce_garment_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid;
  total integer;
begin
  for uid in select distinct user_id from new_rows order by user_id loop
    perform pg_advisory_xact_lock(hashtextextended('garment_limit:' || uid::text, 0));
    select count(*) into total from public.garments where user_id = uid;
    if total > 500 then
      raise exception 'Garment limit reached (% > 500)', total
        using errcode = 'P0001', hint = 'limit_reached';
    end if;
  end loop;
  return null;
end;
$$;

revoke execute on function public.enforce_garment_limit() from public, anon, authenticated;

drop trigger if exists garments_limit on public.garments;
create trigger garments_limit
  after insert on public.garments
  referencing new table as new_rows
  for each statement execute function public.enforce_garment_limit();
