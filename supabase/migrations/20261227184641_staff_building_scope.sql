-- SEC-02: explicit per-contract-building staff access. The rollout stays
-- dormant until the owner maps real staff and approves activation.
create table private.staff_scope_state (
  singleton boolean primary key default true check(singleton),
  enabled boolean not null default false
);
insert into private.staff_scope_state(singleton) values(true);
create table private.staff_context_grants (
  user_id uuid not null references public.service_staff(user_id) on delete restrict,
  site_id uuid not null,
  contract_id uuid not null,
  building_id uuid not null,
  granted_at timestamptz not null default now(),
  primary key(user_id,site_id,contract_id,building_id),
  foreign key(site_id,contract_id,building_id)
    references public.contract_buildings(site_id,contract_id,building_id) on delete restrict
);
create index staff_context_grants_context_idx on private.staff_context_grants(site_id,contract_id,building_id);
alter table private.staff_scope_state enable row level security;
alter table private.staff_context_grants enable row level security;
revoke all on private.staff_scope_state,private.staff_context_grants from public,anon,authenticated,service_role;
create trigger maintenance_write_gate before insert or update or delete or truncate
 on private.staff_scope_state for each statement execute function private.enforce_maintenance();
create trigger maintenance_write_gate before insert or update or delete or truncate
 on private.staff_context_grants for each statement execute function private.enforce_maintenance();

-- Caller-bound helper. Null contract/building means the corresponding directory
-- level, never a request to broaden a concrete contextual row's authorization.
create function private.has_staff_context(p_site uuid,p_contract uuid,p_building uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select (select private.is_service_staff()) and (
   (select private.can_manage_facilities())
   or exists(select 1 from private.staff_scope_state where singleton and not enabled)
   or exists(select 1 from private.staff_context_grants g
     where g.user_id=auth.uid() and g.site_id=p_site
       and (p_contract is null or g.contract_id=p_contract)
       and (p_building is null or g.building_id=p_building))
 )
$$;
revoke all on function private.has_staff_context(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.has_staff_context(uuid,uuid,uuid) to authenticated;

-- Preserve separately granted client access and the manager directory. In
-- particular, one permitted building must not reveal every building/contract
-- at its site, or a published PDF from an unrelated internal contract.
alter policy "Read own admission or staff directory" on public.site_memberships
 using (user_id=(select auth.uid()) or private.has_staff_context(site_id,null,null));
alter policy "Read assigned sites or staff sites" on public.sites
 using (private.has_staff_context(id,null,null) or exists(
   select 1 from public.site_memberships m where m.site_id=sites.id and m.user_id=auth.uid() and m.is_active));
alter policy "Read buildings of visible sites" on public.buildings
 using (private.has_staff_context(site_id,null,id) or exists(
   select 1 from public.site_memberships m where m.site_id=buildings.site_id and m.user_id=auth.uid() and m.is_active));
alter policy "Read managed or published contracts" on public.contracts
 using ((select private.can_manage_facilities()) or (published_version_id is not null and (
   private.has_staff_context(site_id,id,null) or exists(select 1 from public.site_memberships m
     where m.site_id=contracts.site_id and m.user_id=auth.uid() and m.is_active))));
alter policy "Internal staff read contract building links" on public.contract_buildings
 using (private.has_staff_context(site_id,contract_id,building_id));

-- The private summary function bypasses table RLS intentionally; it therefore
-- MUST enforce the same live scope before returning any operational metadata.
create or replace function private.workspace_contracts(p_site_id uuid)
returns table(id uuid,site_id uuid,created_at timestamptz,title text,contract_number text,
 starts_on text,ends_on text,state text,has_published_document boolean)
language sql stable security definer set search_path='' as $$
 select c.id,c.site_id,c.created_at,v.details->>'title',v.details->>'number',
 v.details->>'starts_on',v.details->>'ends_on',v.details->>'state',c.published_version_id is not null
 from public.contracts c cross join lateral (
  select details from public.contract_versions v where v.contract_id=c.id order by version desc limit 1
 ) v
 where c.site_id=p_site_id and private.has_staff_context(c.site_id,c.id,null)
$$;

-- Even future permissive policies cannot widen contextual data. Existing
-- unstructured legacy requests deliberately retain their old workflow.
create policy "Context scope for request reads" on public.service_requests as restrictive
 for select to authenticated using (contract_id is null or private.has_staff_context(site_id,contract_id,building_id));
create policy "Context scope for request inserts" on public.service_requests as restrictive
 for insert to authenticated with check (contract_id is null or private.has_staff_context(site_id,contract_id,building_id));
create policy "Context scope for request updates" on public.service_requests as restrictive
 for update to authenticated using (contract_id is null or private.has_staff_context(site_id,contract_id,building_id))
 with check (contract_id is null or private.has_staff_context(site_id,contract_id,building_id));
-- request_events and private.defect_photos already depend on the caller's
-- visible request through invoker RLS. No extra permissive policy is added.

-- Assignment must not send a new task to an engineer who cannot open it.
-- This helper is not executable by API callers (the user argument is trusted
-- only by the trigger and the caller-checked directory function below).
create function private.eligible_context_assignee(p_user uuid,p_site uuid,p_contract uuid,p_building uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.service_staff s where s.user_id=p_user and s.is_active) and (
   exists(select 1 from private.staff_scope_state where singleton and not enabled)
   or exists(select 1 from public.facility_managers m where m.user_id=p_user and m.is_active)
   or exists(select 1 from private.staff_context_grants g where g.user_id=p_user
     and g.site_id=p_site and g.contract_id=p_contract and g.building_id=p_building)
 )
$$;
revoke all on function private.eligible_context_assignee(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
create function private.validate_context_assignee()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.contract_id is not null and new.assigned_to is not null
    and not exists(select 1 from private.staff_scope_state where singleton and not enabled)
    and not private.eligible_context_assignee(new.assigned_to,new.site_id,new.contract_id,new.building_id) then
   raise insufficient_privilege using message='Engineer has no active access to this contract building';
 end if;
 return new;
end;
$$;
revoke all on function private.validate_context_assignee() from public,anon,authenticated,service_role;
create trigger validate_context_assignee before update on public.service_requests
 for each row execute function private.validate_context_assignee();

-- Safe candidate list for the contextual request detail and conflict reload.
-- Never return a directory for an unknown or inaccessible request ID.
create function private.context_assignees(p_request_id uuid)
returns table(user_id uuid,display_name text,is_active boolean)
language sql stable security definer set search_path='' as $$
 select s.user_id,s.display_name,s.is_active from public.service_staff s
 join public.service_requests r on r.id=p_request_id and r.contract_id is not null
 where private.has_staff_context(r.site_id,r.contract_id,r.building_id)
 and (exists(select 1 from private.staff_scope_state where singleton and not enabled)
   or private.eligible_context_assignee(s.user_id,r.site_id,r.contract_id,r.building_id))
 order by s.display_name,s.user_id
$$;
revoke all on function private.context_assignees(uuid) from public,anon,authenticated,service_role;
grant execute on function private.context_assignees(uuid) to authenticated;
create function public.context_assignees(p_request_id uuid)
returns table(user_id uuid,display_name text,is_active boolean)
language sql stable security invoker set search_path='' as $$select * from private.context_assignees(p_request_id)$$;
revoke all on function public.context_assignees(uuid) from public,anon,authenticated,service_role;
grant execute on function public.context_assignees(uuid) to authenticated;
