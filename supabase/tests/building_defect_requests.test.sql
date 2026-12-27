begin;
create extension if not exists pgtap with schema extensions;
select plan(44);
insert into auth.users(id,email) values
 ('15000000-0000-4000-8000-000000000001','defect-manager@example.test'),
 ('15000000-0000-4000-8000-000000000002','defect-engineer@example.test'),
 ('15000000-0000-4000-8000-000000000003','defect-client@example.test');
update private.request_admission_state set enabled=true where singleton;
update public.profiles set request_submission_admitted=true
where id='15000000-0000-4000-8000-000000000003';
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
select is((select count(*)::int from public.service_requests where operation_key='15000000-0000-4000-8000-000000000051'),1,'Exactly one request');
select is((select site from public.service_requests where operation_key='15000000-0000-4000-8000-000000000051'),'Building A1','Canonical display name');
select is((select count(*)::int from public.request_events where request_id=(select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051')),1,'Creation event once');
select is((select id from (select * from public.create_building_defect('15000000-0000-4000-8000-000000000051','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')) r),(select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051'),'Retry returns same request');
select is((select count(*)::int from public.request_events where request_id=(select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051')),1,'Replay emits no event');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000051','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Different fault','high')$$,'PT409',null,'Changed observation conflicts');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000051','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'PT409',null,'Same building different contract conflicts on replay');
select throws_ok($$select * from public.create_service_request('15000000-0000-4000-8000-000000000051','Building A1','CCTV','Camera offline','high')$$,'PT409',null,'Legacy RPC cannot replay internal defect');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000052','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000022','CCTV','Cabinet 2','Camera offline','high')$$,'PT404',null,'Cannot use unlinked building');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000052','15000000-0000-4000-8000-000000000012','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'PT404',null,'Wrong site denied');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000052','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','  ','Camera offline','high')$$,'23514',null,'Location is required');
select throws_ok($$update public.service_requests set contract_id='15000000-0000-4000-8000-000000000032' where id=(select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051')$$,'42501',null,'Context cannot be rewritten by staff');
select throws_ok($$update public.service_requests set description='Replacement' where id=(select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051')$$,'42501',null,'Observation immutable');
select lives_ok($$select * from public.process_service_request((select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051'),1,'15000000-0000-4000-8000-000000000002','in_progress','')$$,'Assign and start');
select lives_ok($$select * from public.process_service_request((select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051'),2,'15000000-0000-4000-8000-000000000002','closed','Repaired connector and verified camera')$$,'Result recorded when closed');
select is((select description from public.service_requests where id=(select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051')),'Camera offline','Original symptom survives closure');
select is((select count(*)::int from public.request_events where request_id=(select id from public.service_requests where user_id='15000000-0000-4000-8000-000000000002' and operation_key='15000000-0000-4000-8000-000000000051')),3,'Three history events');
select is((select count(*)::int from public.service_requests where contract_id='15000000-0000-4000-8000-000000000032'),0,'Other contract has no defect');
select lives_ok($$insert into public.service_requests(user_id,operation_key,site,site_id,contract_id,building_id,system,equipment_location,description,priority) values('15000000-0000-4000-8000-000000000002','15000000-0000-4000-8000-000000000052','Spoofed label','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021','CCTV','Room 2','Fault 2','low')$$,'Valid direct contextual insert');
select is((select site from public.service_requests where operation_key='15000000-0000-4000-8000-000000000052'),'Building A1','Direct insert canonicalizes label');
select lives_ok($$select * from public.create_service_request('15000000-0000-4000-8000-000000000053','Personal legacy','CCTV','Legacy request','low')$$,'Staff also retains legacy submission');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000053','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'PT409',null,'Context RPC cannot replay legacy');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000003';
select is((select count(*)::int from public.service_requests where contract_id is not null),0,'Admitted client cannot read internal defects');
select is((select count(*)::int from public.request_events),0,'Admitted client cannot read internal history');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000054','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'42501',null,'Client cannot create internal defect');
select throws_ok($$insert into public.service_requests(user_id,operation_key,site,site_id,contract_id,building_id,system,equipment_location,description,priority) values('15000000-0000-4000-8000-000000000003','15000000-0000-4000-8000-000000000054','Fake','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Room','Fault','low')$$,'42501',null,'Client direct context insert denied');
select lives_ok($$select * from public.create_service_request('15000000-0000-4000-8000-000000000054','Client legacy','CCTV','Legacy request','low')$$,'Client legacy submission still available');
select is((select count(*)::int from public.service_requests),1,'Client can read own legacy request');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000001';
select lives_ok($$select pg_temp.contract('15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000043',1,'ended')$$,'Contract ends');
select is((select count(*)::int from public.service_requests where contract_id='15000000-0000-4000-8000-000000000031'),1,'Ended contract retains history');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000054','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'PT404',null,'No new defect on ended contract');
reset role;
update private.maintenance_state set enabled=true where singleton;
set local role authenticated;
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000054','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'PT503',null,'Maintenance gate protects new RPC');
reset role;
update private.maintenance_state set enabled=false where singleton;
update public.sites set is_archived=true where id='15000000-0000-4000-8000-000000000011';
set local role authenticated;
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000054','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'PT404',null,'Archived site rejects new defect');
reset role;
update public.service_staff set is_active=false where user_id='15000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000002';
select is((select count(*)::int from public.service_requests where contract_id is not null),0,'Revoked creator loses own contextual requests');
select is((select count(*)::int from public.service_requests),1,'Revoked creator retains only legacy own request');
select is((select count(*)::int from public.request_events),1,'Revoked creator retains only legacy events');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000051','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'42501',null,'Revoked creator cannot replay context');
set local role anon;
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000051','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'42501',null,'Anonymous cannot call defect RPC');
reset role;
select * from finish();
rollback;
