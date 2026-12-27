# Administrative admission (SEC-01)

This is the first proposed hardening slice. Public self-registration is removed
from the web interface; development and test Auth configuration disable signup.
The hosted Auth switch is **not deployed by a migration** and must be turned off
by the owner during the approved release. Do not rely on the frontend alone.

## Authorization

When enabled, the restrictive INSERT policy permits legacy submissions only from
active service staff or a profile explicitly admitted by a trusted administrator.
New accounts default to unadmitted. Neither ordinary users nor staff can change
their own admission through the Data API or user metadata. Existing own requests
and their history remain readable, and an exact replay returns the existing row
without adding an event. Deactivation of staff or revocation of a client is
evaluated against current database rows, without requiring a new session.
Internal building requests retain the existing active-staff/context checks.
The legacy site text remains free-form; contract-specific staff/customer scope
and MFA are separate planned hardening steps.

## Safe activation, after owner approval

The migration intentionally stages the policy with enforcement initially off:
the current database contains legacy client accounts, and automatically granting
all existing accounts would perpetuate the original admission gap. The pilot
is blocked until the following are completed. Do not merge or deploy this
change merely to close the signup button.

1. Back up and verify restore; inventory existing account IDs and explicitly
   approve which legacy clients may still create requests. Do not grant all
   existing accounts automatically. The change retains their history.
2. With the new schema installed, a trusted operator may set
   `public.profiles.request_submission_admitted` on specifically approved user
   IDs. To revoke a legacy client, set the same field false. Do not expose a
   service-role key in the browser or ship a public administration endpoint.
3. Disable public account creation in hosted Supabase Auth; preserve existing
   sign-in and administrator-created accounts. Verify email invitation and
   recovery settings before sending real invitations.
4. While the application is not accepting real pilot data, explicitly enable
   `private.request_admission_state.enabled` for its singleton row using the
   trusted SQL operator. This is separate from application deployment. Do not
   change the switch during a maintenance/backup window.
5. Verify an approved client, unapproved account, revoked account with its
   existing token, active/inactive staff and exact retry. Check direct API
   requests, not only UI. Verify no real client is unexpectedly blocked before
   opening the pilot. Record activated state and approved cohort with access
   restricted to the owner.

The staged switch preserves compatibility with pinned historical application
rollback/fixtures until an explicit activation decision. Once activated, do
not disable it for an application rollback: previously approved clients still
use the same legacy RPC, and older signup UI remains blocked by hosted Auth.
The rollback drill must be repeated with explicitly admitted fixtures before
production activation. Keep the migration and authorization data during an app
rollback. No live account creation, grants or changes are part of this PR.
