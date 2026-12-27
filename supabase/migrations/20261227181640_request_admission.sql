-- Staged admission for the legacy request form. The switch is initially off
-- so the owner can explicitly approve existing accounts before activation.
-- Do not load real pilot data until the switch is on and hosted signup is off.
alter table public.profiles
  add column request_submission_admitted boolean not null default false;
revoke insert (request_submission_admitted), update (request_submission_admitted)
  on public.profiles from public, anon, authenticated;
-- The existing column-specific INSERT/UPDATE grants remain unchanged.
grant update (request_submission_admitted) on public.profiles to service_role;

create table private.request_admission_state (
  singleton boolean primary key default true check (singleton),
  enabled boolean not null default false
);
insert into private.request_admission_state (singleton) values (true);
alter table private.request_admission_state enable row level security;
revoke all on private.request_admission_state from public, anon, authenticated, service_role;
-- Do not allow this operational switch to change during a maintenance backup.
create trigger maintenance_write_gate before insert or update or delete or truncate
on private.request_admission_state for each statement execute function private.enforce_maintenance();

-- Authorization is based on current role/profile rows, not editable JWT metadata.
-- Missing state fails closed. Legacy own history and safe idempotent replays remain readable.
create function private.can_submit_legacy_request()
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and (
    exists (select 1 from private.request_admission_state where singleton and not enabled)
    or private.is_service_staff()
    or exists (
      select 1 from public.profiles
      where id = auth.uid() and request_submission_admitted
    )
  );
$$;
revoke all on function private.can_submit_legacy_request() from public, anon, authenticated, service_role;
grant execute on function private.can_submit_legacy_request() to authenticated;

-- Restrictive: later permissive INSERT policies cannot accidentally bypass admission.
-- Internal building requests still require the existing active-staff policy and trigger.
create policy "Legacy submissions require administrative admission"
on public.service_requests as restrictive for insert to authenticated
with check (contract_id is not null or (select private.can_submit_legacy_request()));
