# Security

## Threats and answers

| Threat | Answer |
| --- | --- |
| Reading or changing another organization's data | Tenant taken from the verified user, never from the request; filter in one shared service; composite foreign keys in MySQL; 404 for foreign resources |
| Doing more than one's role allows | One global guard. A handler that declares no access rule is refused |
| Stolen password database | Argon2id with a salt per user |
| Guessing passwords | 10 sign-in attempts per minute and address; account locked for 15 minutes after 5 failures; same message and same duration whether the account exists or not |
| Stolen access token | Kept in memory only, valid for 15 minutes, useless once the account is blocked |
| Stolen refresh token | HttpOnly, SameSite=Strict, Secure cookie, limited to the authentication path. Stored hashed. Used once: replaying it revokes the whole session |
| Cross-site request forgery | Requests need a bearer token. The two endpoints that read the cookie are covered by SameSite=Strict |
| Script injection | Angular escapes values; the Content Security Policy only allows scripts from the application itself |
| SQL injection | Bound parameters everywhere. The only values placed in SQL text are constants from the code |
| Forged readings | Ingestion keys of 240 random bits, stored hashed, revocable, tied to one organization. Range, date and unit checks |
| Setting fields one should not | Unknown properties are refused, `organizationId` included |
| Spreadsheet formulas in exports | Text starting with `=`, `+`, `-` or `@` is neutralized |
| Flooding | Limits per address, 256 kB bodies, 500 readings per batch, 100 rows per page, 92 days per report |
| Open redirect after sign-in | Only paths inside the application are followed |

## Access control

| Resource | Administrator | Manager | Operator |
| --- | --- | --- | --- |
| Organizations | Manage | | |
| Users | Manage | Manage, own organization, cannot create administrators | See names |
| Farms, zones, crops, devices, rules | Manage, in a chosen organization | Manage | Read |
| Ingestion keys, refused readings | Manage, in a chosen organization | Manage | |
| Incidents, advice | Act | Act, assign to anyone | Act, assign to oneself |
| Reports and exports | Read | Read | Read |
| Audit trail | Read all | Read own organization | |

The account is reloaded on every request, so a new role, a blocked user or an archived organization takes effect immediately. Hidden buttons in the interface are a convenience; the server decides.

The live connection uses the same check. The server chooses the room, and closes the connection when the token expires.

## Secrets

- `.env` is ignored by Git. `.env.example` only holds values containing `dev-only`, which the API refuses when `NODE_ENV=production`.
- On Railway, the platform generates the database password, and `JWT_SECRET`, the simulator keys and the demo password are derived from it with HMAC-SHA256. Changing it signs everyone out, and the seeded simulator keys and demo password keep their old values. On your own server, `scripts/generate-env.sh` creates random secrets. None of them pass through GitHub.
- GitHub holds no deployment secret: Railway watches the `production` branch.
- Error messages about configuration name the variable, never its value.
- Logs hold method, path, status, duration and request id. No header, body or query string.

## Audit trail

Records configuration changes, incident actions, sign-ins, failed sign-ins, exports and refused attempts, with the user, the time, the resource and the request id. Passwords and keys are redacted. The API offers no way to change or delete an entry.

## Network

- MySQL is never public. Locally it sits on a Docker network without outside access, attached to the API only. On Railway it only has a private address in the project, and the API connects with TLS. The certificate is signed by MySQL itself, so its identity is not verified.
- In production, only the web server has a public address, over HTTPS. Railway manages the certificate. On your own server, only ports 22, 80 and 443 are open and Caddy does the same.
- Containers of the API and the web server do not run as root.

## Verification

| Check | Result |
| --- | --- |
| Automated tests of authentication, roles and tenant isolation | Pass, see [TESTING.md](TESTING.md) |
| `npm audit --omit=dev`, frontend | 0 vulnerabilities (29 December 2026) |
| `npm audit --omit=dev`, backend | 3 moderate, 0 high, 0 critical (29 December 2026) |
| Trivy scan of both images | Runs in the pipeline before publication and stops on a fixable critical finding. Both images pass, with 0 fixable critical findings ([run 3](https://github.com/imengoob/agrisense/actions/runs/52426841240), 29 December 2026) |

The first scan stopped the publication: the nginx base image contained 5 fixable critical findings (nginx 1.30.6 and brotli 1.2.0, [run 1](https://github.com/imengoob/agrisense/actions/runs/52424610958)). The web image now installs the fixed versions while it is built, and no longer contains the optional nginx modules, which are not used. The full report of each image is attached to every pipeline run.

The 3 moderate findings of the backend are one chain: `typeorm 0.3` → `glob` → `minimatch`, both about hostile file patterns. TypeORM only uses `glob` to find entity files from a pattern; AgriSense lists its entities explicitly and no user input reaches it. TypeORM 1.x fixes it with breaking changes and is planned.

Development tools of the frontend (`@angular/build`) also have known findings. They run at build time and are not in the image.

## Known limitations

- The lock after 5 failures lets someone who knows an address keep that person out. The delay is short, and a manager can lift it.
- Signing out revokes the session, but an access token already issued stays valid until it expires, 15 minutes at most.
- Rate limits are counted in memory, per API instance.
- There is no second factor, no email-based password recovery, and no check against leaked passwords.
- The application account of MySQL can change the schema, because it runs the migrations. On Railway it is the administrator account that the platform creates. A stricter setup would use two accounts; the audit trail would then also be protected from the application account.
- Styles need `unsafe-inline` in the Content Security Policy, because Angular injects component styles.
