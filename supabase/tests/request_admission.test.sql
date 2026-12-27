begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users(id,email,raw_user_meta_data) values
 ('18000000-0000-4000-8000-000000000001','admitted@example.test','{}'),
 ('18000000-0000-4000-8000-000000000002','outsider@example.test','{"request_submission_admitted":true}'),
 ('18000000-0000-4000-8000-000000000003','engineer@example.test','{}');
update public.profiles set request_submission_admitted=true
where id='18000000-0000-4000-8000-000000000001';
insert into public.service_staff(user_id,display_name) values
 ('18000000-0000-4000-8000-000000000003','Admission Engineer');

select ok((select relrowsecurity from pg_class where oid='private.request_admission_state'::regclass),'Private state has RLS');
select ok(not has_table_privilege('authenticated','private.request_admission_state','UPDATE'),'Authenticated cannot toggle enforcement');
select ok(not has_table_privilege('service_role','private.request_admission_state','UPDATE'),'Operator SQL is required to toggle enforcement');
select ok(not has_column_privilege('authenticated','public.profiles','request_submission_admitted','UPDATE'),'Users cannot grant their own admission');
select ok(not has_column_privilege('authenticated','public.profiles','request_submission_admitted','INSERT'),'Users cannot insert their own admission');
select ok(not has_function_privilege('anon','private.can_submit_legacy_request()','EXECUTE'),'Anonymous role cannot invoke admission helper');

set local role authenticated;
set local request.jwt.claim.sub='18000000-0000-4000-8000-000000000002';
select lives_ok($$select * from public.create_service_request('18000000-0000-4000-8000-000000000010','Legacy site','CCTV','Existing ticket','low')$$,'Staged rollout preserves existing service until explicit activation');
reset role;
update private.request_admission_state set enabled=true where singleton;

set local role authenticated;
select is(private.can_submit_legacy_request(),false,'Editable metadata cannot admit an outsider');
select throws_ok($$update public.profiles set request_submission_admitted=true where id='18000000-0000-4000-8000-000000000002'$$,'42501',null,'Direct self-admission blocked');
select throws_ok($$insert into public.service_requests(user_id,operation_key,site,system,description) values ('18000000-0000-4000-8000-000000000002',gen_random_uuid(),'Other site','CCTV','Rejected ticket')$$,'42501',null,'Direct Data API insert without admission blocked');
select throws_ok($$select * from public.create_service_request('18000000-0000-4000-8000-000000000011','Other site','CCTV','Rejected ticket','low')$$,'42501',null,'RPC cannot create for unadmitted user');
select is((select count(*)::integer from public.service_requests),1,'Existing own history still readable');
select lives_ok($$select * from public.create_service_request('18000000-0000-4000-8000-000000000010','Legacy site','CCTV','Existing ticket','low')$$,'Safe replay returns the existing own ticket');
select is((select count(*)::integer from public.request_events),1,'Rejected creation and replay did not add events');

set local request.jwt.claim.sub='18000000-0000-4000-8000-000000000001';
select is(private.can_submit_legacy_request(),true,'Explicitly admitted client is allowed');
select lives_ok($$select * from public.create_service_request('18000000-0000-4000-8000-000000000012','Approved site','CCTV','Accepted ticket','medium')$$,'Admitted client can submit');
reset role;
update public.profiles set request_submission_admitted=false where id='18000000-0000-4000-8000-000000000001';
set local role authenticated;
select throws_ok($$select * from public.create_service_request('18000000-0000-4000-8000-000000000013','Approved site','CCTV','Rejected after revocation','low')$$,'42501',null,'Same JWT loses new submission permission after revocation');
select is((select count(*)::integer from public.service_requests),1,'Revoked client retains own history');

set local request.jwt.claim.sub='18000000-0000-4000-8000-000000000003';
select lives_ok($$select * from public.create_service_request('18000000-0000-4000-8000-000000000014','Staff site','CCTV','Engineer ticket','low')$$,'Active staff retain submission rights');
reset role;
update public.service_staff set is_active=false where user_id='18000000-0000-4000-8000-000000000003';
set local role authenticated;
select throws_ok($$select * from public.create_service_request('18000000-0000-4000-8000-000000000015','Staff site','CCTV','Rejected after deactivation','low')$$,'42501',null,'Inactive staff cannot submit unless separately admitted');
reset role;
delete from private.request_admission_state where singleton;
set local role authenticated;
set local request.jwt.claim.sub='18000000-0000-4000-8000-000000000002';
select is(private.can_submit_legacy_request(),false,'Missing state fails closed for unadmitted users');
reset role;
select * from finish();
rollback;
