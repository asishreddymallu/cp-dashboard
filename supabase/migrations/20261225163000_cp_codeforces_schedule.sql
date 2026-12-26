-- Milestone 3: run the Codeforces sync every 10 minutes.
--
-- pg_cron starts the job and pg_net POSTs to the Vercel route
-- /api/sync/codeforces, which checks the bearer secret and syncs whatever is
-- due: submissions and rating every run, contests hourly, the problemset daily.
--
-- The route's URL and the secret live in Supabase Vault as cf_sync_url and
-- cf_sync_secret, never in this repo. Until both exist the job does nothing.

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

create extension if not exists pg_net with schema extensions;

-- Supabase enables Vault on new projects; this makes sure, since without it
-- every run would fail on vault.decrypted_secrets with no other sign.
create extension if not exists supabase_vault;

create function private.invoke_codeforces_sync()
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  sync_url text;
  sync_secret text;
begin
  select decrypted_secret into sync_url
  from vault.decrypted_secrets where name = 'cf_sync_url';
  select decrypted_secret into sync_secret
  from vault.decrypted_secrets where name = 'cf_sync_secret';

  if sync_url is null or sync_secret is null then
    return null; -- not switched on yet
  end if;

  -- pg_net gives up after 2 s by default. A sync can use all of the route's
  -- 60 s maxDuration, so wait a little longer than that for its reply.
  return net.http_post(
    url := sync_url,
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || sync_secret,
      'Content-Type', 'application/json'
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 70000
  );
end;
$$;

-- Only the cron job calls it; it runs as postgres, the function's owner. The
-- API roles are named too, in case a default privilege ever grants them EXECUTE.
revoke all on function private.invoke_codeforces_sync() from public, anon, authenticated, service_role;

select cron.schedule(
  'codeforces-sync',
  '*/10 * * * *',
  'select private.invoke_codeforces_sync()'
);

-- cron.job_run_details never shrinks on its own (Supabase's Cron guide).
select cron.schedule(
  'cron-history-cleanup',
  '17 3 * * *',
  $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$
);
