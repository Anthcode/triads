-- Licznik dzienny „Co jeśli?”. Dostęp tylko z funkcji brzegowej (service_role).
create table public.whatif_usage (
  day  date not null,
  who  text not null,               -- skrót SHA-256 z dnia i adresu IP
  hits integer not null default 0,
  primary key (day, who)
);
alter table public.whatif_usage enable row level security;   -- bez polityk: nikt z zewnątrz
revoke all on public.whatif_usage from anon, authenticated;

create function public.whatif_take(p_who text, p_per_ip integer, p_total integer)
returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
  today date := (now() at time zone 'utc')::date;
  mine integer;
  everyone integer;
begin
  -- jedno zapytanie naraz, żeby równoległe nie przeskoczyły limitu
  perform pg_advisory_xact_lock(hashtext('whatif_take'));
  delete from public.whatif_usage where day < today;
  select coalesce(sum(hits), 0) into everyone from public.whatif_usage where day = today;
  select coalesce(max(hits), 0) into mine from public.whatif_usage where day = today and who = p_who;
  if not (everyone < p_total and mine < p_per_ip) then
    return false;
  end if;
  insert into public.whatif_usage (day, who, hits) values (today, p_who, 1)
    on conflict (day, who) do update set hits = public.whatif_usage.hits + 1;
  return true;
end
$$;
revoke execute on function public.whatif_take(text, integer, integer) from public, anon, authenticated;
grant execute on function public.whatif_take(text, integer, integer) to service_role;
grant select, insert, update, delete on public.whatif_usage to service_role;
