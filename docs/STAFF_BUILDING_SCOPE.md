# SEC-02: engineer access by contract building

Draft for the internal pilot, stacked on SEC-01. No production migration or
activation is authorized by developing this change.

## Access matrix (proposed)

- Active facility managers keep full internal operational access. Active service
  engineers receive explicit grants to exact `(site, contract, building)` links.
  A shared physical building in another contract does not inherit the grant.
- Within a granted context an engineer can see requests and repair history,
  register observations, process the shared queue, and attach photos. Assignees
  must be active managers or engineers granted the exact context. The assignment
  selector uses the same server-side eligibility on initial load and refresh.
- Existing explicit client membership still grants its original directory and
  published-PDF access, never internal requests or photos. No new client rights.
- Unstructured legacy requests have no reliable building identity; their old
  staff queue stays unchanged. Restricting that queue or reserving work only to
  the specifically assigned engineer is a separate policy decision. Do not treat
  this change alone as full tenant or row-assignee isolation.

## Staging and operation

The new private state initially has `enabled=false`. This is a safe deployment
compatibility mode, **not hardened production**. Do not load real museum data
until the owner verifies the access map and authorizes `enabled=true`.

A trusted database operator (not API users or service-role credentials) maps
active staff against existing contract-building links in the private grant table.
Never infer these grants from account metadata or existing customer membership.
Canonical UUIDs, active staff status and the composite FK are mandatory. Review
managers separately. No automatic broad default or backfill is provided.

Plan the activation with a verified backup, a closed-write maintenance window,
and exact synthetic checks. Both the switch and grant changes obey the existing
maintenance write gate; make operator-approved changes while the gate is open in
an expressly controlled window, not via a bypass. Check each staff member has
only intended context; check that a manager can reassign any orphaned requests.
After revocation, future database reads and writes with the same JWT are denied
for that context. Previously downloaded files are not recalled. On offboarding,
remove grants as well as deactivating the staff member; review grants before any
later reactivation.

No destructive changes to assignments/history/files are made. Do not turn the
switch off as normal rollback: it broadens access. Use application rollback or
forward fix in maintenance after owner review. Activation, grant provisioning,
production SQL, merging and deployment remain separately controlled.
