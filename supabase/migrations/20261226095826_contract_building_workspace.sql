-- Additive, explicit many-to-many link. No implicit backfill or client visibility.
alter table public.contracts add constraint contracts_site_id_id_key unique (site_id,id);
create table public.contract_buildings (
  site_id uuid not null,
  contract_id uuid not null,
  building_id uuid not null,
  linked_by uuid not null default auth.uid() references auth.users(id) on delete restrict,
  linked_at timestamptz not null default now(),
  primary key (contract_id,building_id),
  foreign key (site_id,contract_id) references public.contracts(site_id,id) on delete restrict,
  foreign key (site_id,building_id) references public.buildings(site_id,id) on delete restrict
);
create index contract_buildings_site_contract_idx on public.contract_buildings(site_id,contract_id);
create index contract_buildings_site_building_idx on public.contract_buildings(site_id,building_id);
create index contract_buildings_actor_idx on public.contract_buildings(linked_by);
alter table public.contract_buildings enable row level security;
revoke all on public.contract_buildings from public,anon,authenticated;
grant select on public.contract_buildings to authenticated;
grant insert (site_id,contract_id,building_id) on public.contract_buildings to authenticated;
grant select,insert,update,delete on public.contract_buildings to service_role;
create policy "Internal staff read contract building links" on public.contract_buildings
 for select to authenticated using ((select private.is_service_staff()));
create policy "Managers link buildings" on public.contract_buildings
 for insert to authenticated with check (
  (select private.can_manage_facilities()) and linked_by=(select auth.uid())
  and exists (select 1 from public.sites s where s.id=site_id and not s.is_archived)
 );
create trigger maintenance_write_gate before insert or update or delete or truncate
 on public.contract_buildings for each statement execute function private.enforce_maintenance();

-- The existing staff model covers the service company's directory. Give active
-- staff only operational contract identity/summary, NOT unpublished PDF bytes,
-- full contract version data or management audit. Existing policies remain intact.
create function private.workspace_contracts(p_site_id uuid)
returns table(id uuid,site_id uuid,created_at timestamptz,title text,contract_number text,
 starts_on text,ends_on text,state text,has_published_document boolean)
language sql stable security definer set search_path='' as $$
 select c.id,c.site_id,c.created_at,v.details->>'title',v.details->>'number',
 v.details->>'starts_on',v.details->>'ends_on',v.details->>'state',c.published_version_id is not null
 from public.contracts c cross join lateral (
  select details from public.contract_versions v where v.contract_id=c.id order by version desc limit 1
 ) v
 where c.site_id=p_site_id and (select auth.uid()) is not null and (select private.is_service_staff())
$$;
revoke all on function private.workspace_contracts(uuid) from public,anon,service_role;
grant execute on function private.workspace_contracts(uuid) to authenticated;
create function public.workspace_contracts(p_site_id uuid)
returns table(id uuid,site_id uuid,created_at timestamptz,title text,contract_number text,
 starts_on text,ends_on text,state text,has_published_document boolean)
language sql stable security invoker set search_path='' as $$select * from private.workspace_contracts(p_site_id)$$;
revoke all on function public.workspace_contracts(uuid) from public,anon,service_role;
grant execute on function public.workspace_contracts(uuid) to authenticated;

create function public.workspace_access() returns boolean
language sql stable security invoker set search_path='' as $$select private.is_service_staff()$$;
revoke all on function public.workspace_access() from public,anon,service_role;
grant execute on function public.workspace_access() to authenticated;

-- Idempotent set addition. No update/delete privilege for authenticated users.
-- The two composite FKs reject a contract/building from a different site.
create function public.link_contract_building(p_site_id uuid,p_contract_id uuid,p_building_id uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not private.can_manage_facilities() then
  raise insufficient_privilege using message='Management admission required';
 end if;
 if not exists(select 1 from public.contracts c where c.id=p_contract_id and c.site_id=p_site_id) or
    not exists(select 1 from public.buildings b where b.id=p_building_id and b.site_id=p_site_id) then
  raise sqlstate 'PT404' using message='Contract or building not available in this site';
 end if;
 insert into public.contract_buildings(site_id,contract_id,building_id)
 values(p_site_id,p_contract_id,p_building_id) on conflict(contract_id,building_id) do nothing;
 return exists(select 1 from public.contract_buildings cb where cb.site_id=p_site_id
  and cb.contract_id=p_contract_id and cb.building_id=p_building_id);
end;
$$;
revoke all on function public.link_contract_building(uuid,uuid,uuid) from public,anon,service_role;
grant execute on function public.link_contract_building(uuid,uuid,uuid) to authenticated;

create function public.workspace_buildings(p_site_id uuid,p_contract_id uuid,p_linked boolean)
returns table(id uuid,name text,address text)
language sql stable security invoker set search_path='' as $$
 select b.id,b.name,b.address from public.buildings b
 where b.site_id=p_site_id and (select private.is_service_staff())
 and exists(select 1 from public.workspace_contracts(p_site_id) c where c.id=p_contract_id)
 and (p_linked or (select private.can_manage_facilities()))
 and p_linked = exists (
  select 1 from public.contract_buildings cb where cb.site_id=p_site_id
  and cb.contract_id=p_contract_id and cb.building_id=b.id)
$$;
revoke all on function public.workspace_buildings(uuid,uuid,boolean) from public,anon,service_role;
grant execute on function public.workspace_buildings(uuid,uuid,boolean) to authenticated;
