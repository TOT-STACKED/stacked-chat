-- 019_relock_legacy_tables: close the public (anon) key out of the legacy tables again.
-- 002 locked these on 2026-10-15. A test on 2026-12-12 found that read and write access for the public
-- key had come back on several of them, and that a policy on venues let it read 3 venues, including
-- dashboard_token. Nothing in Stacked Chat reads these tables from the browser: the server uses the
-- service-role key, which bypasses RLS. Same steps as 002, so re-running is harmless.
--
-- To check afterwards, this should return no rows:
--   select table_name, grantee, privilege_type from information_schema.role_table_grants
--   where table_schema = 'public' and grantee in ('anon', 'authenticated')
--     and table_name in ('conversations','documents','images','leads','nps_scores','tickets','videos','venues','venue_members');

do $$
declare t text; pol record;
begin
  foreach t in array array['conversations','documents','images','leads','nps_scores','tickets','videos','venues','venue_members']
  loop
    if to_regclass(format('public.%I', t)) is null then continue; end if;
    execute format('alter table public.%I enable row level security', t);
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy %I on public.%I', pol.policyname, t);
    end loop;
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;
