begin;
create extension if not exists pgtap with schema extensions;
select plan(39);
insert into auth.users(id,email) values
 ('14000000-0000-4000-8000-000000000001','workspace-manager@example.test'),
 ('14000000-0000-4000-8000-000000000002','workspace-engineer@example.test'),
 ('14000000-0000-4000-8000-000000000003','workspace-client@example.test');
insert into public.service_staff(user_id,display_name) values
 ('14000000-0000-4000-8000-000000000001','Workspace manager'),
 ('14000000-0000-4000-8000-000000000002','Workspace engineer');
insert into public.facility_managers(user_id) values ('14000000-0000-4000-8000-000000000001');
insert into public.sites(id,name) values
 ('14000000-0000-4000-8000-000000000011','Campus A'),
 ('14000000-0000-4000-8000-000000000012','Campus B');
insert into public.site_memberships(site_id,user_id) values
 ('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000003');
insert into public.buildings(id,site_id,name) values
 ('14000000-0000-4000-8000-000000000021','14000000-0000-4000-8000-000000000011','Building A1'),
 ('14000000-0000-4000-8000-000000000022','14000000-0000-4000-8000-000000000011','Building A2'),
 ('14000000-0000-4000-8000-000000000023','14000000-0000-4000-8000-000000000012','Building B1');
create function pg_temp.contract(id uuid,site uuid,v uuid,r integer,status text) returns jsonb language sql as $$
 select public.save_contract_version(id,site,v,r,jsonb_build_object('number','CP-B01','title','Internal agreement','customer','Synthetic','provider','Service company','starts_on','2026-01-01','ends_on','','state',status,'responsible_id','14000000-0000-4000-8000-000000000001','notes','Confidential note'),'contract.pdf',encode(convert_to('%PDF-1.4 fixture','UTF8'),'base64'))
$$;
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-4000-8000-000000000001';
select lives_ok($$select pg_temp.contract('14000000-0000-4000-8000-000000000031','14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000041',0,'active')$$,'First contract');
select lives_ok($$select pg_temp.contract('14000000-0000-4000-8000-000000000032','14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000042',0,'active')$$,'Second contract');
select is((select count(*)::int from public.contract_buildings),0,'No automatic links');
select is(public.link_contract_building('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000031','14000000-0000-4000-8000-000000000021'),true,'Manager links first building');
select is(public.link_contract_building('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000031','14000000-0000-4000-8000-000000000021'),true,'Idempotent replay');
select is(public.link_contract_building('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000031','14000000-0000-4000-8000-000000000022'),true,'Contract has multiple buildings');
select is(public.link_contract_building('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000032','14000000-0000-4000-8000-000000000021'),true,'Building shared by multiple contracts');
select is((select count(*)::int from public.contract_buildings),3,'Distinct pairs only');
select is((select count(*)::int from public.workspace_buildings('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000032',true)),1,'Second contract excludes unlinked A2');
select is((select count(*)::int from public.workspace_buildings('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000032',false)),1,'Only remaining candidate');
select throws_ok($$select public.link_contract_building('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000031','14000000-0000-4000-8000-000000000023')$$,'PT404',null,'Cross-site RPC rejected');
select throws_ok($$insert into public.contract_buildings(site_id,contract_id,building_id) values('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000031','14000000-0000-4000-8000-000000000023')$$,'23503',null,'Cross-site direct write rejected by FK');
select throws_ok($$delete from public.contract_buildings$$,'42501',null,'No destructive removal');
select throws_ok($$update public.contract_buildings set building_id='14000000-0000-4000-8000-000000000022'$$,'42501',null,'No mutation of existing link identity');
select lives_ok($$select pg_temp.contract('14000000-0000-4000-8000-000000000031','14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000043',1,'ended')$$,'Contract version can record completion');
select is((select count(*)::int from public.contract_buildings where contract_id='14000000-0000-4000-8000-000000000031'),2,'Completion preserves building links');
select is((select count(*)::int from public.contract_buildings where linked_by=auth.uid()),3,'Link records actor without user-provided identity');
reset role;
update private.maintenance_state set enabled=true where singleton;
set local role authenticated;
select throws_ok($$select public.link_contract_building('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000032','14000000-0000-4000-8000-000000000022')$$,'PT503',null,'Maintenance gate protects linking');
reset role;
update private.maintenance_state set enabled=false where singleton;
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-4000-8000-000000000002';
select is(public.workspace_access(),true,'Active engineer admitted');
select is((select count(*)::int from public.workspace_contracts('14000000-0000-4000-8000-000000000011')),2,'Engineer sees internal contract summaries');
select is((select count(*)::int from public.workspace_buildings('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000031',true)),2,'Engineer reads linked buildings');
select is((select count(*)::int from public.workspace_buildings('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000032',false)),0,'Only managers get candidates');
select is((select count(*)::int from public.contract_versions),0,'Engineer does not gain draft PDF metadata');
select is((select count(*)::int from public.download_contract_file('14000000-0000-4000-8000-000000000041')),0,'Engineer does not gain draft bytes');
select throws_ok($$select public.link_contract_building('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000032','14000000-0000-4000-8000-000000000022')$$,'42501',null,'Engineer cannot link');
set local request.jwt.claim.sub='14000000-0000-4000-8000-000000000003';
select is(public.workspace_access(),false,'Client is not workspace staff');
select is((select count(*)::int from public.workspace_contracts('14000000-0000-4000-8000-000000000011')),0,'Admitted client sees no internal contract summaries');
select is((select count(*)::int from private.workspace_contracts('14000000-0000-4000-8000-000000000011')),0,'Private definer also checks caller');
select is((select count(*)::int from public.contract_buildings),0,'Admitted client sees no links');
select is((select count(*)::int from public.workspace_buildings('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000031',true)),0,'Known IDs do not expose workspace');
select throws_ok($$insert into public.contract_buildings(site_id,contract_id,building_id) values('14000000-0000-4000-8000-000000000011','14000000-0000-4000-8000-000000000032','14000000-0000-4000-8000-000000000022')$$,'42501',null,'Client cannot insert directly');
set local request.jwt.claim.sub='14000000-0000-4000-8000-000000000001';
select lives_ok($$select public.publish_contract('14000000-0000-4000-8000-000000000031',2,'14000000-0000-4000-8000-000000000041')$$,'Legacy publication still works');
set local request.jwt.claim.sub='14000000-0000-4000-8000-000000000003';
select is((select count(*)::int from public.download_contract_file('14000000-0000-4000-8000-000000000041')),1,'Published PDF still readable for admitted client');
select is((select count(*)::int from public.workspace_contracts('14000000-0000-4000-8000-000000000011')),0,'Publication never grants workspace summary');
select is((select count(*)::int from public.contract_buildings),0,'Publication never grants building links');
reset role;
update public.service_staff set is_active=false where user_id='14000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub='14000000-0000-4000-8000-000000000002';
select is(public.workspace_access(),false,'Same session loses revoked access');
select is((select count(*)::int from public.contract_buildings),0,'Revoked engineer cannot read links');
set local role anon;
select throws_ok($$select * from public.contract_buildings$$,'42501',null,'Anonymous cannot read table');
select throws_ok($$select * from public.workspace_contracts('14000000-0000-4000-8000-000000000011')$$,'42501',null,'Anonymous cannot query summary RPC');
reset role;
select * from finish();
rollback;
