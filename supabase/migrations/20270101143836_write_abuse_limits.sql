-- Pilot budgets are database-level, not a browser/IP check. The trusted
-- operator reviews them before release. Never expose the policy row to API roles.
create table private.write_limits (
  singleton boolean primary key default true check (singleton),
  legacy_per_user_day integer not null default 30 check (legacy_per_user_day > 0),
  legacy_per_day integer not null default 300 check (legacy_per_day > 0),
  defect_per_user_day integer not null default 60 check (defect_per_user_day > 0),
  defect_per_day integer not null default 300 check (defect_per_day > 0),
  photo_per_user_day integer not null default 80 check (photo_per_user_day > 0),
  photo_per_day integer not null default 400 check (photo_per_day > 0),
  photo_max_count integer not null default 2000 check (photo_max_count > 0),
  photo_max_bytes bigint not null default 100663296 check (photo_max_bytes > 0),
  lock_version boolean not null default false
);
insert into private.write_limits(singleton) values(true);
alter table private.write_limits enable row level security;
revoke all on private.write_limits from public, anon, authenticated, service_role;
create trigger maintenance_write_gate before insert or update or delete or truncate
  on private.write_limits for each statement execute function private.enforce_maintenance();

create index service_requests_quota_day_idx on public.service_requests(created_at, user_id);
create index defect_photos_quota_day_idx on private.defect_photos(uploaded_at, uploader_id);

-- These AFTER INSERT triggers run only for actual inserted rows, not a
-- successful idempotent replay or INSERT ON CONFLICT DO NOTHING. RLS and the
-- existing validation triggers have already admitted the write. A rejection
-- rolls back the entire statement, including the request event and any quota
-- lock update. No quotas on reads, repair/closure, or existing evidence.
--
-- Updating the singleton (not merely taking an advisory lock) serializes
-- quota decisions. Under READ COMMITTED, the separate volatile SELECT after
-- the lock sees the committed preceding writer. A concurrent repeatable-read
-- or serializable transaction instead gets a serialization failure, never a
-- stale successful quota check. Counts use actual rows, not a divergent ledger.
-- This deliberately trades write throughput for consistency in the small pilot.
create function private.enforce_request_write_limits()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare
  limits private.write_limits%rowtype;
  day_start timestamptz := date_trunc('day', new.created_at at time zone 'UTC') at time zone 'UTC';
  day_end timestamptz := day_start + interval '24 hours';
  personal_count bigint;
  total_count bigint;
begin
  update private.write_limits set lock_version = not lock_version
    where singleton returning * into limits;
  if not found then
    raise sqlstate 'PT503' using message = 'Write limits unavailable';
  end if;
  select count(*) filter (where r.user_id=new.user_id), count(*)
    into personal_count, total_count
    from public.service_requests r
    where r.created_at >= day_start and r.created_at < day_end
      and (r.contract_id is null) = (new.contract_id is null);
  if new.contract_id is null then
    if personal_count > limits.legacy_per_user_day or total_count > limits.legacy_per_day then
      raise sqlstate 'PT429' using message = 'Daily request limit reached';
    end if;
  elsif personal_count > limits.defect_per_user_day or total_count > limits.defect_per_day then
    raise sqlstate 'PT429' using message = 'Daily defect limit reached';
  end if;
  return null;
end;
$$;
revoke all on function private.enforce_request_write_limits() from public, anon, authenticated, service_role;
create trigger enforce_request_write_limits after insert on public.service_requests
  for each row execute function private.enforce_request_write_limits();

create function private.enforce_photo_write_limits()
returns trigger language plpgsql volatile security definer set search_path = '' as $$
declare
  limits private.write_limits%rowtype;
  day_start timestamptz := date_trunc('day', new.uploaded_at at time zone 'UTC') at time zone 'UTC';
  day_end timestamptz := day_start + interval '24 hours';
  personal_count bigint;
  day_count bigint;
  all_count bigint;
  all_bytes bigint;
begin
  update private.write_limits set lock_version = not lock_version
    where singleton returning * into limits;
  if not found then
    raise sqlstate 'PT503' using message = 'Write limits unavailable';
  end if;
  select count(*) filter (where p.uploader_id=new.uploader_id), count(*)
    into personal_count, day_count from private.defect_photos p
    where p.uploaded_at >= day_start and p.uploaded_at < day_end;
  if personal_count > limits.photo_per_user_day or day_count > limits.photo_per_day then
    raise sqlstate 'PT429' using message = 'Daily photo limit reached';
  end if;
  select count(*), coalesce(sum(octet_length(p.jpeg)),0)
    into all_count, all_bytes from private.defect_photos p;
  if all_count > limits.photo_max_count or all_bytes > limits.photo_max_bytes then
    raise sqlstate 'PT507' using message = 'Photo capacity reached';
  end if;
  return null;
end;
$$;
revoke all on function private.enforce_photo_write_limits() from public, anon, authenticated, service_role;
create trigger enforce_photo_write_limits after insert on private.defect_photos
  for each row execute function private.enforce_photo_write_limits();
