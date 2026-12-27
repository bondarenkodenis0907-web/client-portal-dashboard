begin;
create extension if not exists pgtap with schema extensions;
select plan(53);
insert into auth.users(id,email) values
 ('15000000-0000-4000-8000-000000000001','defect-manager@example.test'),
 ('15000000-0000-4000-8000-000000000002','defect-engineer@example.test'),
 ('15000000-0000-4000-8000-000000000003','defect-client@example.test'),
 ('15000000-0000-4000-8000-000000000004','other-engineer@example.test'),
 ('15000000-0000-4000-8000-000000000005','unscoped-engineer@example.test');
insert into public.service_staff(user_id,display_name) values
 ('15000000-0000-4000-8000-000000000001','Workspace manager'),
 ('15000000-0000-4000-8000-000000000002','Workspace engineer'),
 ('15000000-0000-4000-8000-000000000004','Other engineer'),
 ('15000000-0000-4000-8000-000000000005','Unscoped engineer');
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
select is(public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red()),true,'Photo stored before scoped rollout');
select lives_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000052','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Other contract','high')$$,'Same building under other contract');
select set_config('test.other_id',(select id::text from public.service_requests where operation_key='15000000-0000-4000-8000-000000000052'),true);
create function pg_temp.other_id() returns uuid language sql as $$select current_setting('test.other_id')::uuid$$;
select is((select count(*)::int from public.workspace_contracts('15000000-0000-4000-8000-000000000011')),2,'Staged mode preserves existing contract reads');
select is((select count(*)::int from public.context_assignees(pg_temp.defect_id())),4,'Staged mode keeps staff directory');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000001';
select lives_ok($$select public.publish_contract('15000000-0000-4000-8000-000000000032',1,'15000000-0000-4000-8000-000000000042')$$,'Publish unrelated contract for separate client entitlement');
reset role;
insert into private.staff_context_grants(user_id,site_id,contract_id,building_id) values
 ('15000000-0000-4000-8000-000000000002','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000021'),
 ('15000000-0000-4000-8000-000000000004','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021');
select ok(not has_table_privilege('authenticated','private.staff_context_grants','INSERT'),'Staff cannot self-grant');
select ok(not has_table_privilege('service_role','private.staff_scope_state','UPDATE'),'Only trusted operator can enable scope');
select ok(not has_function_privilege('authenticated','private.eligible_context_assignee(uuid,uuid,uuid,uuid)','EXECUTE'),'No arbitrary identity oracle');
select ok(not has_function_privilege('anon','public.context_assignees(uuid)','EXECUTE'),'Anonymous cannot query directory');
select throws_ok($$insert into private.staff_context_grants(user_id,site_id,contract_id,building_id) values('15000000-0000-4000-8000-000000000002','15000000-0000-4000-8000-000000000012','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000023')$$,'23503',null,'Cross-site grant rejected');
update private.staff_scope_state set enabled=true where singleton;
set local role authenticated;
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000002';
select is((select count(*)::int from public.sites),1,'Only assigned site visible');
select is((select count(*)::int from public.buildings),1,'Only assigned building visible');
select is((select count(*)::int from public.contract_buildings),1,'Exact link only, not same-building second contract');
select is((select count(*)::int from public.workspace_contracts('15000000-0000-4000-8000-000000000011')),1,'Internal summaries honor scope');
select is((select count(*)::int from private.workspace_contracts('15000000-0000-4000-8000-000000000011')),1,'Direct private summary cannot bypass');
select is((select count(*)::int from public.workspace_buildings('15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031',true)),1,'Workspace has only authorized building');
select is((select count(*)::int from public.workspace_buildings('15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032',true)),0,'No other contract building listing');
select is((select count(*)::int from public.download_contract_file('15000000-0000-4000-8000-000000000042')),0,'Unrelated published PDF cannot leak through staff site');
select is((select count(*)::int from public.service_requests where contract_id is not null),1,'Exact contextual request visible');
select is((select count(*)::int from public.service_requests where id=pg_temp.other_id()),0,'Own request is hidden after contextual restriction');
select is((select count(*)::int from public.request_events where request_id=pg_temp.other_id()),0,'Hidden history follows request RLS');
select is((select count(*)::int from public.list_defect_photos(pg_temp.defect_id())),1,'Photo visible within scope');
select is((select count(*)::int from public.context_assignees(pg_temp.defect_id())),2,'Only manager and scoped engineer are assignable');
select is((select count(*)::int from public.context_assignees(pg_temp.other_id())),0,'No directory for inaccessible request');
select throws_ok($$select * from public.process_service_request(pg_temp.defect_id(),1,'15000000-0000-4000-8000-000000000004','in_progress','')$$,'42501',null,'Out-of-scope assignee rejected');
select lives_ok($$select * from public.process_service_request(pg_temp.defect_id(),1,'15000000-0000-4000-8000-000000000002','in_progress','')$$,'Scoped engineer can start task');
select throws_ok($$select * from public.process_service_request(pg_temp.other_id(),1,'15000000-0000-4000-8000-000000000002','in_progress','')$$,'PT404',null,'Other contextual request cannot be processed by RPC');
select lives_ok($$update public.service_requests set expected_version=1 where id=pg_temp.other_id()$$,'Direct update cannot affect hidden rows');
select throws_ok($$select * from public.create_building_defect('15000000-0000-4000-8000-000000000053','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000031','15000000-0000-4000-8000-000000000022','CCTV','Cabinet 2','Outside building','high')$$,'PT404',null,'Other building in same contract denied');
select throws_ok($$insert into public.service_requests(user_id,operation_key,site,site_id,contract_id,building_id,system,equipment_location,description,priority) values(auth.uid(),gen_random_uuid(),'Other','15000000-0000-4000-8000-000000000011','15000000-0000-4000-8000-000000000032','15000000-0000-4000-8000-000000000021','CCTV','Room','Other fault','low')$$,'PT404',null,'Direct cross-contract insert denied');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000004';
select is((select count(*)::int from public.service_requests where id=pg_temp.defect_id()),0,'Another scoped engineer cannot read first contract');
select is((select count(*)::int from public.download_defect_photo(pg_temp.defect_id(),'before',1)),0,'Known photo URL cannot cross contract');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'after',1,pg_temp.red())$$,'PT404',null,'Other engineer cannot append photo');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000005';
select is((select count(*)::int from public.sites),0,'Unscoped staff sees no directory');
select is((select count(*)::int from public.service_requests where contract_id is not null),0,'Unscoped staff sees no defects');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000003';
select is((select count(*)::int from public.buildings),2,'Explicit client membership keeps directory');
select is((select count(*)::int from public.download_contract_file('15000000-0000-4000-8000-000000000042')),1,'Explicit client membership keeps published PDF');
select is((select count(*)::int from public.service_requests where contract_id is not null),0,'Client cannot access internal defects');
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000001';
select is((select count(*)::int from public.contract_buildings),3,'Manager retains all links');
select is((select count(*)::int from public.service_requests where contract_id is not null),2,'Manager retains all defects');
select is((select version from public.service_requests where id=pg_temp.other_id()),1,'Denied direct update left other defect unchanged');
reset role;
delete from private.staff_context_grants where user_id='15000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub='15000000-0000-4000-8000-000000000002';
select is((select count(*)::int from public.service_requests where id=pg_temp.defect_id()),0,'Same JWT immediately loses previously assigned defect');
select is((select count(*)::int from public.request_events where request_id=pg_temp.defect_id()),0,'Same JWT loses history');
select is((select count(*)::int from public.download_defect_photo(pg_temp.defect_id(),'before',1)),0,'Same JWT loses photo');
select is((select count(*)::int from public.context_assignees(pg_temp.defect_id())),0,'Same JWT loses eligible directory');
reset role;
update private.maintenance_state set enabled=true where singleton;
select throws_ok($$update private.staff_scope_state set enabled=false where singleton$$,'PT503',null,'Maintenance protects scope switch');
select throws_ok($$delete from private.staff_context_grants$$,'PT503',null,'Maintenance protects grants');
reset role;
select * from finish();
rollback;
