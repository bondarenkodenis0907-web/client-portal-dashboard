-- Small internal evidence photos live in the same encrypted DB archive as
-- the defect. Private schema is not exposed by Data API. No public object URL.
-- JPEG envelope: only baseline single-scan, bounded dimensions, no APP/COM
-- metadata or trailing payload. The application additionally decodes/re-encodes.
create function private.is_defect_jpeg(p_bytes bytea)
returns boolean language plpgsql immutable strict security invoker set search_path = '' as $$
declare
  n integer := octet_length(p_bytes);
  pos integer := 2;
  marker integer;
  len integer;
  width_px integer;
  height_px integer;
  has_frame boolean := false;
begin
  if n < 32 or n > 262144 or substring(p_bytes from 1 for 2) <> decode('ffd8','hex')
    or substring(p_bytes from n-1 for 2) <> decode('ffd9','hex') then return false; end if;
  while pos < n-2 loop
    if get_byte(p_bytes,pos) <> 255 or pos+3 >= n then return false; end if;
    marker := get_byte(p_bytes,pos+1);
    len := get_byte(p_bytes,pos+2)*256 + get_byte(p_bytes,pos+3);
    if len < 2 or pos+2+len >= n then return false; end if;
    if marker = 192 then
      if has_frame or len <> 17 or get_byte(p_bytes,pos+4) <> 8 or get_byte(p_bytes,pos+9) <> 3 then return false; end if;
      height_px := get_byte(p_bytes,pos+5)*256 + get_byte(p_bytes,pos+6);
      width_px := get_byte(p_bytes,pos+7)*256 + get_byte(p_bytes,pos+8);
      if width_px not between 1 and 1600 or height_px not between 1 and 1600 then return false; end if;
      has_frame := true;
    elsif marker = 218 then
      if not has_frame or len <> 12 or get_byte(p_bytes,pos+4) <> 3 then return false; end if;
      pos := pos+2+len;
      if pos >= n-2 then return false; end if;
      -- A single entropy scan may contain escaped FF bytes only. No
      -- additional segments (including EXIF/GPS, comments) or second image.
      while pos < n-2 loop
        if get_byte(p_bytes,pos) = 255 then
          if pos+1 >= n-2 or get_byte(p_bytes,pos+1) <> 0 then return false; end if;
          pos := pos+2;
        else
          pos := pos+1;
        end if;
      end loop;
      return pos = n-2;
    elsif marker not in (196,219) then
      return false;
    end if;
    pos := pos+2+len;
  end loop;
  return false;
end;
$$;
revoke all on function private.is_defect_jpeg(bytea) from public, anon;
grant execute on function private.is_defect_jpeg(bytea) to authenticated, service_role;

create table private.defect_photos (
  request_id uuid not null references public.service_requests(id) on delete restrict,
  phase text not null check (phase in ('before','after')),
  slot smallint not null check (slot between 1 and 2),
  uploader_id uuid not null references auth.users(id) on delete restrict,
  uploaded_at timestamptz not null default now(),
  jpeg bytea not null check (private.is_defect_jpeg(jpeg)),
  sha256 text generated always as (encode(sha256(jpeg),'hex')) stored,
  primary key (request_id,phase,slot)
);
alter table private.defect_photos enable row level security;
revoke all on private.defect_photos from public, anon, authenticated, service_role;
grant select on private.defect_photos to authenticated, service_role;
grant insert (request_id,phase,slot,uploader_id,jpeg) on private.defect_photos to authenticated;
grant insert,delete on private.defect_photos to service_role;
create policy "Active staff read contextual photos" on private.defect_photos for select to authenticated using (
  (select private.is_service_staff()) and exists (
    select 1 from public.service_requests r where r.id=request_id and r.contract_id is not null
  )
);
create policy "Active staff append own contextual photos" on private.defect_photos for insert to authenticated with check (
  (select private.is_service_staff()) and uploader_id=(select auth.uid()) and exists (
    select 1 from public.service_requests r where r.id=request_id and r.contract_id is not null
  )
);
create trigger maintenance_write_gate before insert or update or delete or truncate
  on private.defect_photos for each statement execute function private.enforce_maintenance();

-- Slot is the retry identity. Same author + same bytes returns true; a
-- conflicting upload cannot replace evidence. Late uploads retain server time.
create function public.save_defect_photo(p_request_id uuid,p_phase text,p_slot integer,p_jpeg_base64 text)
returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  owner_id uuid := auth.uid();
  bytes bytea;
  saved private.defect_photos%rowtype;
begin
  if owner_id is null or not private.is_service_staff() then raise insufficient_privilege using message='Active staff required'; end if;
  if p_request_id is null or p_phase is null or p_phase not in ('before','after')
    or p_slot is null or p_slot not between 1 and 2 or p_jpeg_base64 is null
    or length(p_jpeg_base64) > 354200 then
    raise invalid_parameter_value using message='Invalid photo';
  end if;
  bytes := decode(p_jpeg_base64,'base64');
  if not private.is_defect_jpeg(bytes) then raise invalid_parameter_value using message='Invalid photo'; end if;
  if not exists(select 1 from public.service_requests r where r.id=p_request_id and r.contract_id is not null) then
    raise sqlstate 'PT404' using message='Defect unavailable';
  end if;
  select * into saved from private.defect_photos where request_id=p_request_id and phase=p_phase and slot=p_slot;
  if not found then
    insert into private.defect_photos(request_id,phase,slot,uploader_id,jpeg)
      values(p_request_id,p_phase,p_slot,owner_id,bytes)
      on conflict (request_id,phase,slot) do nothing returning * into saved;
    if not found then
      select * into saved from private.defect_photos where request_id=p_request_id and phase=p_phase and slot=p_slot;
      if not found then raise serialization_failure using message='Retry the same photo'; end if;
    end if;
  end if;
  if saved.uploader_id is distinct from owner_id or saved.jpeg is distinct from bytes then
    raise sqlstate 'PT409' using message='Photo slot already occupied';
  end if;
  return true;
end;
$$;
create function public.list_defect_photos(p_request_id uuid)
returns table(phase text,slot smallint,uploader_id uuid,uploaded_at timestamptz,sha256 text)
language sql stable security invoker set search_path = '' as $$
  select p.phase,p.slot,p.uploader_id,p.uploaded_at,p.sha256
  from private.defect_photos p where p.request_id=p_request_id order by p.phase,p.slot
$$;
create function public.download_defect_photo(p_request_id uuid,p_phase text,p_slot integer)
returns table(jpeg_base64 text,sha256 text)
language sql stable security invoker set search_path = '' as $$
  select encode(p.jpeg,'base64'),p.sha256 from private.defect_photos p
  where p.request_id=p_request_id and p.phase=p_phase and p.slot=p_slot
$$;
revoke all on function public.save_defect_photo(uuid,text,integer,text),
  public.list_defect_photos(uuid), public.download_defect_photo(uuid,text,integer)
  from public,anon,service_role;
grant execute on function public.save_defect_photo(uuid,text,integer,text),
  public.list_defect_photos(uuid),public.download_defect_photo(uuid,text,integer)
  to authenticated;
