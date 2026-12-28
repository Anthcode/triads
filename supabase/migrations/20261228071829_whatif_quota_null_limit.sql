create or replace function public.whatif_take(p_who text, p_per_ip integer, p_total integer)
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
  -- brak limitu (np. literówka w sekrecie) = nic nie przechodzi
  if not coalesce(everyone < p_total and mine < p_per_ip, false) then
    return false;
  end if;
  insert into public.whatif_usage (day, who, hits) values (today, p_who, 1)
    on conflict (day, who) do update set hits = public.whatif_usage.hits + 1;
  return true;
end
$$;
