begin;
create extension if not exists pgtap with schema extensions;
select plan(46);
insert into auth.users(id,email) values
 ('19000000-0000-4000-8000-000000000001','defect-manager@example.test'),
 ('19000000-0000-4000-8000-000000000002','defect-engineer@example.test'),
 ('19000000-0000-4000-8000-000000000003','defect-client@example.test'),
 ('19000000-0000-4000-8000-000000000004','other-engineer@example.test'),
 ('19000000-0000-4000-8000-000000000005','unscoped-engineer@example.test');
insert into public.service_staff(user_id,display_name) values
 ('19000000-0000-4000-8000-000000000001','Workspace manager'),
 ('19000000-0000-4000-8000-000000000002','Workspace engineer'),
 ('19000000-0000-4000-8000-000000000004','Other engineer'),
 ('19000000-0000-4000-8000-000000000005','Unscoped engineer');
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
select lives_ok($$select pg_temp.contract('19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000041',0,'active')$$,'First active contract');
select lives_ok($$select pg_temp.contract('19000000-0000-4000-8000-000000000032','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000042',0,'active')$$,'Second active contract');
select is((select public.link_contract_building('19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000021')),true,'Link building');
select is((select public.link_contract_building('19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000022')),true,'Link building');
select is((select public.link_contract_building('19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000032','19000000-0000-4000-8000-000000000021')),true,'Link building');
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000002';
select lives_ok($$select * from public.create_building_defect('19000000-0000-4000-8000-000000000051','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000031','19000000-0000-4000-8000-000000000021','CCTV','Cabinet 2','Camera offline','high')$$,'Engineer creates defect');

select set_config('test.defect_id',(select id::text from public.service_requests where user_id=auth.uid() and operation_key='19000000-0000-4000-8000-000000000051'),true);
create function pg_temp.defect_id() returns uuid language sql as $$select current_setting('test.defect_id')::uuid$$;
create function pg_temp.red() returns text language sql immutable as $$select '/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAYABgDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAYI/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AnQCOaRAAAAAAf//Z'::text$$;
select is(public.save_defect_photo(pg_temp.defect_id(),'before',1,pg_temp.red()),true,'Photo stored before scoped rollout');

reset role;
-- Mixed staff/client membership must not bypass MFA.
insert into public.site_memberships(site_id,user_id) values
 ('19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000002');
update public.profiles set request_submission_admitted=true where id='19000000-0000-4000-8000-000000000002';
set local role authenticated;
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000001';
select lives_ok($$select public.publish_contract('19000000-0000-4000-8000-000000000031',1,'19000000-0000-4000-8000-000000000041')$$,'Publish PDF for mixed-role bypass check');
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000002';
select is(public.staff_mfa_status(),'optional','Unenrolled staff can work before enforcement');
select lives_ok($$select * from public.create_service_request(gen_random_uuid(),'Legacy site','CCTV','Initial legacy request','low')$$,'Existing staff own legacy workflow works');
select is((select count(*)::int from public.download_contract_file('19000000-0000-4000-8000-000000000041')),1,'Published PDF reachable before enforcement');
reset role;
select ok(not has_table_privilege('authenticated','private.staff_mfa_state','UPDATE'),'Staff cannot toggle enforcement');
select ok(not has_table_privilege('service_role','private.staff_mfa_state','UPDATE'),'Only trusted operator can toggle enforcement');
select ok(not has_function_privilege('anon','public.staff_mfa_status()','EXECUTE'),'Anonymous cannot call status');
select ok((select relrowsecurity from pg_class where oid='private.staff_mfa_state'::regclass),'Private switch has RLS');
select is((select count(*)::int from pg_policy where polname='Staff session requires MFA' and not polpermissive),14,'All application tables have restrictive policies');
-- A verified factor is synthetic here; browser tests use the real Auth API.
insert into auth.mfa_factors(id,user_id,factor_type,status,secret,created_at,updated_at)
values ('19000000-0000-4000-8000-000000000061','19000000-0000-4000-8000-000000000002','totp','verified','SYNTHETIC_TEST_ONLY',now(),now());
set local role authenticated;
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000002';
set local request.jwt.claims='{"aal":"aal1","user_metadata":{"aal":"aal2"}}';
select is(public.staff_mfa_status(),'required','Verified enrollment enforces AAL2 even before global activation');
select is(public.workspace_access(),false,'AAL1 cannot use staff workspace');
select is((select count(*)::int from public.profiles),0,'Mixed-role own profile hidden');
select is((select count(*)::int from public.service_requests),0,'Cannot use own-request or staff policy');
select is((select count(*)::int from public.request_events),0,'Request history hidden');
select is((select count(*)::int from public.sites),0,'Explicit client membership cannot bypass MFA');
select is((select count(*)::int from public.buildings),0,'Building directory hidden');
select is((select count(*)::int from public.site_memberships),0,'Own membership hidden');
select is((select count(*)::int from public.contract_buildings),0,'Contract links hidden');
select is((select count(*)::int from public.workspace_contracts('19000000-0000-4000-8000-000000000011')),0,'Definer summary denied');
select is((select count(*)::int from public.download_contract_file('19000000-0000-4000-8000-000000000041')),0,'Known PDF hidden');
select is((select count(*)::int from public.download_defect_photo(pg_temp.defect_id(),'before',1)),0,'Known photo hidden');
select is((select count(*)::int from public.context_assignees(pg_temp.defect_id())),0,'Assignee directory hidden');
select throws_ok($$select * from public.create_service_request(gen_random_uuid(),'Legacy site','CCTV','AAL1 blocked','low')$$,'42501',null,'Direct legacy RPC denied regardless of separate admission');
select throws_ok($$select public.save_defect_photo(pg_temp.defect_id(),'before',2,pg_temp.red())$$,'42501',null,'AAL1 photo write denied');
set local request.jwt.claims='{"aal":"aal2"}';
select is(public.staff_mfa_status(),'verified','Signed top-level AAL2 + live factor accepted');
select is(public.workspace_access(),true,'Verified engineer gets staff workspace');
select is((select count(*)::int from public.download_defect_photo(pg_temp.defect_id(),'before',1)),1,'Verified engineer can open photo');
select is((select count(*)::int from public.download_contract_file('19000000-0000-4000-8000-000000000041')),1,'Verified engineer can open permitted PDF');
reset role;
update private.staff_mfa_state set enabled=true where singleton;
set local role authenticated;
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"aal":"aal1"}';
select is(public.staff_mfa_status(),'required','Global gate includes unenrolled manager');
select is(public.can_manage_facilities(),false,'AAL1 manager cannot administer facilities');
select throws_ok($$select pg_temp.contract('19000000-0000-4000-8000-000000000033','19000000-0000-4000-8000-000000000011','19000000-0000-4000-8000-000000000043',0,'active')$$,'42501',null,'Manager definer write denied');
set local request.jwt.claims='{"aal":"aal2"}';
select is(public.staff_mfa_status(),'required','No verified factor means no manager access even with AAL2');
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000003';
set local request.jwt.claims='{"aal":"aal1"}';
select is(public.staff_mfa_status(),'not_staff','Client not forced to enroll');
select is((select count(*)::int from public.download_contract_file('19000000-0000-4000-8000-000000000041')),1,'Existing client published PDF access unchanged');
set local request.jwt.claim.sub='19000000-0000-4000-8000-000000000002';
set local request.jwt.claims='{"aal":"aal2"}';
select is(public.workspace_access(),true,'Verified engineer remains permitted after global activation');
reset role;
delete from auth.mfa_factors where id='19000000-0000-4000-8000-000000000061';
set local role authenticated;
select is(public.staff_mfa_status(),'required','Removing verified factor revokes staff access even with prior AAL2');
select is((select count(*)::int from public.service_requests),0,'Previous AAL2 token cannot read after factor removal');
reset role;
update private.maintenance_state set enabled=true where singleton;
select throws_ok($$update private.staff_mfa_state set enabled=false where singleton$$,'PT503',null,'Maintenance protects MFA switch');
update private.maintenance_state set enabled=false where singleton;
delete from private.staff_mfa_state;
set local role authenticated;
select is(public.staff_mfa_status(),'required','Missing switch fails closed for unenrolled staff');
reset role;
select * from finish();
rollback;
