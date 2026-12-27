-- SEC-03: an enrolled staff account requires AAL2 immediately. Requiring all
-- active staff to enroll is a separate operator decision, initially disabled.
create table private.staff_mfa_state (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
insert into private.staff_mfa_state(singleton) values(true);
alter table private.staff_mfa_state enable row level security;
revoke all on private.staff_mfa_state from public,anon,authenticated,service_role;
create trigger maintenance_write_gate before insert or update or delete or truncate
 on private.staff_mfa_state for each statement execute function private.enforce_maintenance();

-- Only the caller's status is disclosed. The signed top-level AAL claim is
-- authoritative, never user metadata. A live verified factor is also required.
create function private.staff_mfa_status()
returns text language sql stable security definer set search_path='' as $$
 select case
   when auth.uid() is null or not exists(
     select 1 from public.service_staff s where s.user_id=auth.uid() and s.is_active
   ) then 'not_staff'
   when exists(select 1 from auth.mfa_factors f where f.user_id=auth.uid() and f.status='verified')
     then case when auth.jwt()->>'aal'='aal2' then 'verified' else 'required' end
   when exists(select 1 from private.staff_mfa_state where singleton and not enabled)
     then 'optional'
   else 'required'
 end
$$;
revoke all on function private.staff_mfa_status() from public,anon,authenticated,service_role;
grant execute on function private.staff_mfa_status() to authenticated;
create function public.staff_mfa_status()
returns text language sql stable security invoker set search_path='' as $$
 select private.staff_mfa_status()
$$;
revoke all on function public.staff_mfa_status() from public,anon,authenticated,service_role;
grant execute on function public.staff_mfa_status() to authenticated;

-- Every current privileged staff and manager RPC already calls this helper.
create or replace function private.is_service_staff()
returns boolean language sql stable security definer set search_path='' as $$
 select private.staff_mfa_status() in ('optional','verified')
$$;

-- An AAL1 staff session must not fall through to a permissive own-row/client
-- membership policy. These restrictions also cover direct PostgREST access.
do $$
declare relation regclass;
begin
 foreach relation in array array[
  'public.profiles'::regclass,'public.service_staff'::regclass,
  'public.service_requests'::regclass,'public.request_events'::regclass,
  'public.sites'::regclass,'public.buildings'::regclass,
  'public.site_memberships'::regclass,'public.facility_managers'::regclass,
  'public.contracts'::regclass,'public.contract_versions'::regclass,
  'public.contract_events'::regclass,'public.contract_buildings'::regclass,
  'private.contract_files'::regclass,'private.defect_photos'::regclass
 ] loop
  execute format('create policy "Staff session requires MFA" on %s as restrictive for all to authenticated using ((select private.staff_mfa_status()) <> ''required'') with check ((select private.staff_mfa_status()) <> ''required'')',relation);
 end loop;
end
$$;
