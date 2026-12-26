-- Context is additive; existing requests remain legacy records.
alter table public.contract_buildings add constraint contract_buildings_context_key
  unique (site_id, contract_id, building_id);
alter table public.service_requests
  add column site_id uuid,
  add column contract_id uuid,
  add column building_id uuid,
  add column equipment_location text,
  add constraint service_requests_building_context_fkey
    foreign key (site_id, contract_id, building_id)
    references public.contract_buildings(site_id, contract_id, building_id)
    match full on delete restrict,
  add constraint service_requests_context_check check (
    (site_id is null and contract_id is null and building_id is null and equipment_location is null)
    or (site_id is not null and contract_id is not null and building_id is not null
      and equipment_location is not null and char_length(equipment_location) <= 300
      and equipment_location ~ U&'[^\0009-\000D\0020\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]')
  );
create index service_requests_building_context_idx
  on public.service_requests(site_id, contract_id, building_id, created_at desc, id desc);

-- A former employee must not retain internal defects or their event history
-- through the legacy own-request policy, even if they created the defect.
alter policy "Users can view own service requests" on public.service_requests
  using ((select auth.uid()) = user_id and contract_id is null);
alter policy "Users can create own service requests" on public.service_requests
  with check ((select auth.uid()) = user_id and operation_key is not null
    and (contract_id is null or (select private.is_service_staff())));
grant insert (site_id, contract_id, building_id, equipment_location)
  on public.service_requests to authenticated;

-- Validate direct Data API writes as well as RPC calls. Store a canonical
-- building name snapshot in the legacy display column. No new update grants,
-- so authenticated staff cannot move an issue or rewrite the observation.
create function private.validate_building_defect()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.site_id is null and new.contract_id is null and new.building_id is null then
    return new;
  end if;
  if not private.is_service_staff() then
    raise insufficient_privilege using message = 'Active staff required';
  end if;
  select b.name into new.site
    from public.contract_buildings cb
    join public.buildings b on b.id = cb.building_id and b.site_id = cb.site_id
    join public.sites s on s.id = cb.site_id
    join public.workspace_contracts(new.site_id) c on c.id = cb.contract_id
    where cb.site_id = new.site_id and cb.contract_id = new.contract_id
      and cb.building_id = new.building_id and not s.is_archived and c.state = 'active';
  if not found then
    raise sqlstate 'PT404' using message = 'Active contract building not available';
  end if;
  return new;
end;
$$;
revoke all on function private.validate_building_defect() from public, anon, authenticated;
create trigger validate_building_defect before insert on public.service_requests
  for each row execute function private.validate_building_defect();

-- The old endpoint must never accept an operation key from the new workflow.
create or replace function public.create_service_request(
  p_operation_key uuid,
  p_site text,
  p_system text,
  p_description text,
  p_priority text
)
returns setof public.service_requests
language plpgsql
security invoker
set search_path = ''
as $$
declare
  owner_id uuid := auth.uid();
  stored_request public.service_requests%rowtype;
begin
  if owner_id is null then
    raise insufficient_privilege using message = 'Authentication required';
  end if;
  if p_operation_key is null then
    raise invalid_parameter_value using message = 'Submission key required';
  end if;

  select * into stored_request from public.service_requests
    where user_id = owner_id and operation_key = p_operation_key;
  if not found then
    insert into public.service_requests
      (user_id, operation_key, site, system, description, priority)
    values (owner_id, p_operation_key, p_site, p_system, p_description, p_priority)
    on conflict (user_id, operation_key) do nothing
    returning * into stored_request;

    if not found then
      -- A concurrent insert may have committed after the previous snapshot.
      -- This separate statement gets a fresh snapshot at READ COMMITTED.
      select * into stored_request from public.service_requests
        where user_id = owner_id and operation_key = p_operation_key;
      if not found then
        raise serialization_failure using message = 'Retry the same submission';
      end if;
    end if;
  end if;

  if stored_request.contract_id is not null
    or stored_request.site is distinct from p_site
    or stored_request.system is distinct from p_system
    or stored_request.description is distinct from p_description
    or stored_request.priority is distinct from p_priority then
    raise sqlstate 'PT409' using message = 'Submission already saved with different details';
  end if;
  -- A replay never updates the row or emits another creation event.
  return next stored_request;
end;
$$;

-- Replays compare the immutable context and reported observation; the saved
-- building name may differ after a registry rename, and is not caller input.
create function public.create_building_defect(
  p_operation_key uuid, p_site_id uuid, p_contract_id uuid, p_building_id uuid,
  p_system text, p_equipment_location text, p_description text, p_priority text
)
returns setof public.service_requests
language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  saved public.service_requests%rowtype;
begin
  if owner_id is null or not private.is_service_staff() then
    raise insufficient_privilege using message = 'Active staff required';
  end if;
  if p_operation_key is null or p_site_id is null or p_contract_id is null or p_building_id is null then
    raise invalid_parameter_value using message = 'Submission and building context required';
  end if;
  select * into saved from public.service_requests where user_id=owner_id and operation_key=p_operation_key;
  if not found then
    insert into public.service_requests(user_id, operation_key, site, site_id, contract_id, building_id,
      system, equipment_location, description, priority)
      values(owner_id, p_operation_key, '', p_site_id, p_contract_id, p_building_id,
        p_system, p_equipment_location, p_description, p_priority)
      on conflict (user_id, operation_key) do nothing returning * into saved;
    if not found then
      select * into saved from public.service_requests where user_id=owner_id and operation_key=p_operation_key;
      if not found then
        raise serialization_failure using message = 'Retry the same submission';
      end if;
    end if;
  end if;
  if saved.site_id is distinct from p_site_id or saved.contract_id is distinct from p_contract_id
    or saved.building_id is distinct from p_building_id or saved.system is distinct from p_system
    or saved.equipment_location is distinct from p_equipment_location
    or saved.description is distinct from p_description or saved.priority is distinct from p_priority then
    raise sqlstate 'PT409' using message = 'Submission already saved with different details';
  end if;
  return next saved;
end;
$$;
revoke all on function public.create_building_defect(uuid,uuid,uuid,uuid,text,text,text,text)
  from public, anon, service_role;
grant execute on function public.create_building_defect(uuid,uuid,uuid,uuid,text,text,text,text)
  to authenticated;
