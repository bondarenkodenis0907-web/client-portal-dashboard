begin;
create extension if not exists pgtap with schema extensions;
select plan(35);
insert into auth.users(id,email) values
 ('19000000-0000-4000-8000-000000000001','defect-manager@example.test'),
 ('19000000-0000-4000-8000-000000000002','defect-engineer@example.test'),
 ('19000000-0000-4000-8000-000000000003','defect-client@example.test');
insert into public.service_staff(user_id,display_name) values
 ('19000000-0000-4000-8000-000000000001','Workspace manager'),
 ('19000000-0000-4000-8000-000000000002','Workspace engineer');
insert into public.facility_managers(user_id) values ('19000000-0000-4000-8000-000000000001');
insert into public.sites(id,name) values
 ('19000000-0000-4000-8000-000000000011','Campus A'),
 ('19000000-0000-4000-8000-000000000012','Campus B');
insert into public.site_memberships(site_id,user_id) values
 ('19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000003');
insert into public.buildings(id,site_id,name) values
 ('19000000-0000-4000-8000-000000000021','19000000-0000-4000-8000-000000000011','Building A1'),
 ('19000000-0000-4000-8000-000000000022','19000000-0000-4000-8000-000000000011','Building A2'),
 ('19000000-0000-4000-8000-000000000023','19000000-0000-4000-8000-000000000012','Building B1');
create function pg_temp.contract(id uuid,site uuid,v uuid,r integer,status text) returns jsonb language sql as $$
 select public.save_contract_version(id,site,v,r,jsonb_build_object('number','CP-B01','title','Internal agreement','customer','Synthetic','provider','Service company','starts_on','2026-01-01','ends_on','','state',status,'responsible_id','19000000-0000-4000-8000-000000000001','notes','Confidential note'),'contract.pdf',encode(convert_to('%PDF-1.4 fixture','UTF8'),'base64'))
$$;
set local role authenticated;
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000001';
select pg_temp.contract('19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000041',0,'active');
select public.link_contract_building('19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000021');
select public.link_contract_building('19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000022');
reset role;
create function pg_temp.red() returns text language sql immutable as $$select '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAYI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AnQCOaRAAAAAAf//Z'::text$$;
create function pg_temp.blue() returns text language sql immutable as $$select '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AnsBpFHAAAAAAf//Z'::text$$;
select ok((select relrowsecurity from pg_class where oid='private.write_limits'::regclass),'Quota policy uses RLS');
select ok(not has_table_privilege('authenticated','private.write_limits','SELECT,INSERT,UPDATE,DELETE'),'Authenticated cannot read or change limits');
select ok(not has_table_privilege('service_role','private.write_limits','SELECT,INSERT,UPDATE,DELETE'),'Service API key cannot alter limits');
select ok(not has_table_privilege('anon','private.write_limits','SELECT,INSERT,UPDATE,DELETE'),'Anonymous cannot alter limits');
select ok(not has_function_privilege('authenticated','private.enforce_request_write_limits()','EXECUTE'),'Request trigger not directly callable');
select ok(not has_function_privilege('authenticated','private.enforce_photo_write_limits()','EXECUTE'),'Photo trigger not directly callable');

-- Set small limits for this transaction only, keeping existing fixtures in the
-- global tally. Trusted historical records must not count towards today's cap.
insert into public.service_requests(user_id,operation_key,site,system,description,priority,created_at)
values ('19000000-0000-4000-8000-000000000003','19000000-0000-4000-8000-000000000050','Legacy','CCTV','Yesterday','low',now()-interval '1 day');
update private.write_limits set legacy_per_user_day=2,
  legacy_per_day=(select count(*)+3 from public.service_requests where contract_id is null and created_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),
  defect_per_user_day=1,
  defect_per_day=(select count(*)+3 from public.service_requests where contract_id is not null and created_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),
  photo_per_user_day=1,
  photo_per_day=(select count(*)+2 from private.defect_photos where uploaded_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC'),
  photo_max_count=(select count(*)+2 from private.defect_photos),
  photo_max_bytes=(select coalesce(sum(octet_length(jpeg)),0)+octet_length(decode(pg_temp.red(),'base64')) from private.defect_photos)
where singleton;
set local role authenticated;
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000003';
select lives_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000051','Legacy','CCTV','First','low')$$,'First today despite historical request');
select lives_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000052','Legacy','CCTV','Second','low')$$,'Last allowed today');
select throws_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000053','Legacy','CCTV','Third','low')$$,'PT429',null,'Personal legacy cap');
select throws_ok($$insert into public.service_requests(user_id,operation_key,site,system,description,priority) values(auth.uid(),'19000000-0000-4000-8000-000000000053','Legacy','CCTV','Third','low')$$,'PT429',null,'Direct insert also limited');
select lives_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000051','Legacy','CCTV','First','low')$$,'Exact replay still succeeds at cap');
select throws_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000051','Legacy','CCTV','Changed','low')$$,'PT409',null,'Conflicting retry remains conflict');
select is((select count(*)::int from public.service_requests where user_id=auth.uid()),3,'No additional requests persisted');
select is((select count(*)::int from public.request_events where request_id in (select id from public.service_requests where user_id=auth.uid())),3,'No extra creation events');
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000002';
select lives_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000054','Legacy','CCTV','Other user','low')$$,'Separate user may submit until global cap');
select throws_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000055','Legacy','CCTV','Global','low')$$,'PT429',null,'Global legacy cap');
select lives_ok($$select * from public.create_building_defect('19000000-0000-4000-8000-000000000061','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'Internal defects have independent capacity');
select throws_ok($$select * from public.create_building_defect('19000000-0000-4000-8000-000000000062','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000022','CCTV','Cabinet 3','Other building','high')$$,'PT429',null,'Personal defect cap across buildings');
select lives_ok($$select * from public.create_building_defect('19000000-0000-4000-8000-000000000061','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'Exact contextual retry at cap');
select set_config('test.defect_id',(select id::text from public.service_requests where user_id=auth.uid() and operation_key='19000000-0000-4000-8000-000000000061'),true);
create function pg_temp.defect_id() returns uuid language sql as $$select current_setting('test.defect_id')::uuid$$;
select is(public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red()),true,'Photo at exact byte budget');
select is(public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red()),true,'Exact photo replay succeeds despite quota');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,pg_temp.red())$$,'PT429',null,'Daily personal photo limit');
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000001';
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'after',1,pg_temp.blue())$$,'PT507',null,'Byte capacity is shared across staff');
select throws_ok($$insert into private.defect_photos(request_id,phase,slot,uploader_id,jpeg) values(pg_temp.defect_id(),'after',1,auth.uid(),decode(pg_temp.blue(),'base64'))$$,'PT507',null,'Direct photo insert limited');
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),1,'Failed upload leaves evidence unchanged');
select is((select decode(jpeg_base64,'base64') from public.download_defect_photo(pg_temp.defect_id(),'before',1)),decode(pg_temp.red(),'base64'),'Read allowed at photo capacity');
reset role;
update private.write_limits set photo_max_bytes=100663296 where singleton;
set local role authenticated;
select is(public.save_defect_photo(pg_temp.defect_id(),'after',1,pg_temp.blue()),true,'Operator capacity increase admits new photo');
reset role;
update private.write_limits set photo_per_user_day=10 where singleton;
set local role authenticated;
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'after',2,pg_temp.blue())$$,'PT429',null,'Global daily photo cap');
reset role;
update private.write_limits set photo_per_day=400 where singleton;
set local role authenticated;
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'after',2,pg_temp.blue())$$,'PT507',null,'Global count capacity');
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),2,'Only two photos persisted');
reset role;
update private.write_limits set defect_per_day=(select count(*) from public.service_requests where contract_id is not null and created_at >= date_trunc('day',now() at time zone 'UTC') at time zone 'UTC') where singleton;
set local role authenticated;
select throws_ok($$select * from public.create_building_defect('19000000-0000-4000-8000-000000000063','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000021','CCTV','Location','Another staff','high')$$,'PT429',null,'Global internal defect limit');
select lives_ok($$select * from public.process_service_request(pg_temp.defect_id(),1,'19000000-0000-4000-8000-000000000002','in_progress','')$$,'Assign and start at quota');
select lives_ok($$select * from public.process_service_request(pg_temp.defect_id(),2,'19000000-0000-4000-8000-000000000002','closed','Repaired connector and verified camera')$$,'Repair closure at quota');
reset role;
delete from private.write_limits where singleton;
set local role authenticated;
select throws_ok($$select * from public.create_service_request('19000000-0000-4000-8000-000000000056','Legacy','CCTV','Missing policy','low')$$,'PT503',null,'Missing policy fails closed');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'after',2,pg_temp.blue())$$,'PT503',null,'Photo missing policy fails closed');
reset role;
select * from finish();
rollback;
