create table if not exists public.guazheng_sync (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object')
);

alter table public.guazheng_sync enable row level security;
revoke all on public.guazheng_sync from public, anon, authenticated;
grant select, insert, update on public.guazheng_sync to authenticated;

drop policy if exists guazheng_sync_own on public.guazheng_sync;
create policy guazheng_sync_own on public.guazheng_sync
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.guazheng_sync_write(expected integer, document jsonb)
returns boolean
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null or expected < 0 or document is null or octet_length(document::text) > 8388608 then
    raise exception 'Invalid sync request';
  end if;
  if expected = 0 then
    insert into public.guazheng_sync (user_id, revision, payload)
    values (auth.uid(), 1, document)
    on conflict (user_id) do nothing;
  else
    update public.guazheng_sync set payload = document, revision = expected + 1
    where user_id = auth.uid() and revision = expected;
  end if;
  return found;
end;
$$;

revoke all on function public.guazheng_sync_write(integer, jsonb) from public, anon;
grant execute on function public.guazheng_sync_write(integer, jsonb) to authenticated;
