begin;
create extension if not exists pgtap with schema extensions;
select plan(38);
insert into auth.users(id,email) values
 ('15000000-0000-4000-8000-000000000001','defect-manager@example.test'),
 ('15000000-0000-4000-8000-000000000002','defect-engineer@example.test'),
 ('15000000-0000-4000-8000-000000000003','defect-client@example.test');
insert into public.service_staff(user_id,display_name) values
 ('15000000-0000-4000-8000-000000000001','Workspace manager'),
 ('15000000-0000-4000-8000-000000000002','Workspace engineer');
insert into public.facility_managers(user_id) values ('15000000-0000-4000-8000-000000000001');
insert into public.sites(id,name) values
 ('15000000-0000-4000-8000-000000000011','Campus A'),
 ('15000000-0000-4000-8000-000000000012','Campus B');
insert into public.site_memberships(site_id,user_id) values
 ('15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000003');
insert into public.buildings(id,site_id,name) values
 ('15000000-0000-4000-8000-000000000021','15000000-0000-4000-8000-000000000011','Building A1'),
 ('15000000-0000-4000-8000-000000000022','15000000-0000-4000-8000-000000000011','Building A2'),
 ('15000000-0000-4000-8000-000000000023','15000000-0000-4000-8000-000000000012','Building B1');
create function pg_temp.contract(id uuid,site uuid,v uuid,r integer,status text) returns jsonb language sql as $$
 select public.save_contract_version(id,site,v,r,jsonb_build_object('number','CP-B01','title','Internal agreement','customer','Synthetic','provider','Service company','starts_on','2026-01-01','ends_on','','state',status,'responsible_id','15000000-0000-4000-8000-000000000001','notes','Confidential note'),'contract.pdf',encode(convert_to('%PDF-1.4 fixture','UTF8'),'base64'))
$$;
set local role authenticated;
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000001';
select lives_ok($$select pg_temp.contract('15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000041',0,'active')$$,'First active contract');
select lives_ok($$select pg_temp.contract('15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000042',0,'active')$$,'Second active contract');
select is((select public.link_contract_building('15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021')),true,'Link building');
select is((select public.link_contract_building('15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000022')),true,'Link building');
select is((select public.link_contract_building('15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021')),true,'Link building');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000002';
select lives_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000051','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'Engineer creates defect');

select set_config('test.defect_id',(select id::text from public.service_requests where user_id=auth.uid() and operation_key='15000000-0000-4000-8000-000000000051'),true);
create function pg_temp.defect_id() returns uuid language sql as $$select current_setting('test.defect_id')::uuid$$;
create function pg_temp.red() returns text language sql immutable as $$select '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAYI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AnQCOaRAAAAAAf//Z'::text$$;
create function pg_temp.blue() returns text language sql immutable as $$select '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AnsBpFHAAAAAAf//Z'::text$$;
select is(public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red()),true,'Engineer saves before photo');
select is(public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red()),true,'Lost reply replays exact photo');
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),1,'Replay does not duplicate');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.blue())$$,'PT409',null,'Different bytes cannot replace');
select is(public.save_defect_photo(pg_temp.defect_id(),'after',1,pg_temp.blue()),true,'Engineer saves after photo');
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),2,'Separate before and after');
select is((select uploader_id from public.list_defect_photos(pg_temp.defect_id()) where phase='before'),auth.uid(),'Server binds author');
select is((select decode(jpeg_base64,'base64') from public.download_defect_photo(pg_temp.defect_id(),'before',1)),decode(pg_temp.red(),'base64'),'Correct before bytes');
select is((select sha256 from public.download_defect_photo(pg_temp.defect_id(),'after',1)),encode(sha256(decode(pg_temp.blue(),'base64')),'hex'),'Correct after hash');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',3,pg_temp.red())$$,'22023',null,'Slot limit');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'invalid',1,pg_temp.red())$$,'22023',null,'Invalid phase');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,encode(convert_to('<svg/>','UTF8'),'base64'))$$,'22023',null,'Not JPEG');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,repeat('A',354201))$$,'22023',null,'Oversized encoded input');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,encode(decode('ffd8ffe10004abcd','hex')||substring(decode(pg_temp.red(),'base64') from 3),'base64'))$$,'22023',null,'EXIF metadata rejected even via Data API');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,encode(decode(pg_temp.red(),'base64')||decode('00','hex'),'base64'))$$,'22023',null,'Trailing data refused');
select throws_ok($$insert into private.defect_photos(request_id,phase,slot,uploader_id,jpeg) values(pg_temp.defect_id(),'before',2,'15000000-0000-4000-8000-000000000001',decode(pg_temp.red(),'base64'))$$,'42501',null,'Cannot spoof author');
select throws_ok($$update private.defect_photos set jpeg=decode(pg_temp.blue(),'base64') where request_id=pg_temp.defect_id()$$,'42501',null,'Update forbidden');
select throws_ok($$delete from private.defect_photos where request_id=pg_temp.defect_id()$$,'42501',null,'Delete forbidden');
select lives_ok($$select * from public.create_service_request('15000000-0000-4000-8000-000000000053','Personal legacy','CCTV','Legacy request','low')$$,'Legacy request still available');
select throws_ok($$select public.save_defect_photo((select id from public.service_requests where operation_key='15000000-0000-4000-8000-000000000053'),'before',1,pg_temp.red())$$,'PT404',null,'Legacy request cannot receive internal photos');
select is((select count(*)::int from public.list_defect_photos('15000000-0000-4000-8000-000000000099')),0,'Other request has no photo');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),2,'Manager sees internal evidence');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red())$$,'PT409',null,'Other author cannot replay occupied slot');
reset role;
update private.maintenance_state set enabled=true where singleton;
set local role authenticated;
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,pg_temp.red())$$,'PT503',null,'Maintenance blocks photo insertion');
reset role;
update private.maintenance_state set enabled=false where singleton;
set local role authenticated;
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000003';
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),0,'Admitted customer cannot list photos');
select is((select count(*)::int from public.download_defect_photo(pg_temp.defect_id(),'before',1)),0,'Customer cannot download known photo');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,pg_temp.red())$$,'42501',null,'Customer cannot upload');
reset role;
update public.service_staff set is_active=false where user_id='15000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000002';
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),0,'Revoked uploader loses list');
select is((select count(*)::int from public.download_defect_photo(pg_temp.defect_id(),'before',1)),0,'Revoked uploader loses original URL');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red())$$,'42501',null,'Revoked uploader cannot replay');
reset role;
set local role anon;
select throws_ok($$select * from public.download_defect_photo(pg_temp.defect_id(),'before',1)$$,'42501',null,'Anonymous cannot download');
select throws_ok($$select * from public.list_defect_photos(pg_temp.defect_id())$$,'42501',null,'Anonymous cannot list');
reset role;
select * from finish();
rollback;
