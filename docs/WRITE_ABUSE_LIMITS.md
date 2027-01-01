# SEC-04 — Pilot write budgets

The budgets protect the internal maintenance pilot on the free database plan from unbounded successful request creation and photo accumulation. They are enforced inside Postgres, including direct authenticated Data API writes. No paid gateway, IP detection, or additional cloud service is needed. This is not a DDoS mitigation, a total disk quota, or a substitute for Auth and scoped staff access.

| New committed rows | Per user per UTC day | All users per UTC day |
| --- | ---: | ---: |
| Ordinary (legacy) service requests | 30 | 300 |
| Internal building defects | 60 | 300 |
| Defect photos (before and after combined) | 80 | 400 |

All saved defect evidence is additionally limited to **96 MiB of raw JPEG payload, and 2,000 photos**, whichever is reached first. The existing per-photo and per-request slot limits remain. Storage overhead, database indexes, PDF files, Auth, WAL and other data are not included. Monitor actual database usage separately in the Supabase dashboard; stop and review the plan well before the platform limit. The limit does not silently delete or replace photos. Already saved data remains readable subject to access rules. Trusted archival, storage capacity changes and retention must be reviewed separately; do not delete live evidence to make space.

A UTC day resets at 00:00 UTC (03:00 Moscow). New writes count after successful insertion, including simultaneous writers and direct Data API usage. Retrying an identical committed request or photo does not consume another quota; different details/bytes with the same identity still conflict. Rejected operations are atomic and leave no extra row or history event. The existing RLS, admission, staff scope, MFA and maintenance controls still apply. Read access, assignment, closure and existing photo download are not constrained by these quotas.

Legacy and internal request quotas are independent so a burst of ordinary client submissions cannot exhaust the staff defect daily allocation. Global quotas are still shared within each category. For an urgent defect after a limit is reached, the user must contact the service administrator by an established alternative reporting channel; the app preserves the form in the current tab and does not claim that a rejected write was saved. Photo uploads display a capacity or daily limit message and keep the selected file on the current page; keep the original locally. The app does not promise persistence of unsaved inputs after closing or reloading a tab.

## Release and operations

Review the proposed pilot limits against actual staff workload and disk headroom before approving this migration. They become effective when applied; no hosted database has been changed by this PR. No account is automatically exempt. A trusted database operator can review and adjust the positive budget values in the private singleton following normal approval/change control; do not expose it as a public manager action. The maintenance barrier also applies to the policy row. A missing row fails closed. Never set arbitrary large caps to bypass the release/storage plan. Reducing a limit below current usage stops new writes in that category without removing existing data.

Quota decisions use a singleton row update to serialize actual writes. Separate volatile reads of committed table rows keep counts current and avoid a counter drift after restores or trusted cleanup. Increased isolation may instead return a serialization failure; retry the identical operation. This low-throughput design is deliberate for a small pilot; assess contention and query plans before a broader rollout. User-supplied timestamps and ownership cannot override quota identity under the existing column grants and RLS.

Test coverage: SQL policy privacy, per-user/global/category limits, exact retries, direct inserts, UTC day behavior, preserved evidence, byte and count caps, missing-policy failure. The browser suite tests real concurrent writers with different keys at the request cap, a successful exact replay, and the actual HTTP 429 handling. The backup preflight recognizes the new private relation and the restore drill compares its contents, schema and permissions and reruns the archived test suite. A synthetic restore is not a substitute for fresh production archive validation.
