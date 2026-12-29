# Guide for evaluators

Where to find the proof of each requirement of the brief.

## Start here

| | |
| --- | --- |
| Video (3 min 40) | [Watch](https://agrisense-web-production-d88e057d.up.railway.app/demo-video.mp4), or [the file](frontend/public/demo-video.mp4) |
| Live application | https://agrisense-web-production-d88e057d.up.railway.app |
| API documentation | https://agrisense-web-production-d88e057d.up.railway.app/api/docs |
| Pipeline runs | https://github.com/imengoob/agrisense/actions |
| Guided tour | [Ten-minute tour](HOW_TO_USE.md#ten-minute-tour) |

The password of the live demo accounts is sent with the submission. The local accounts are in the [README](README.md#quick-start).

## Evaluation criteria

| Criterion | Points | Where to look |
| --- | --: | --- |
| Functional completeness | 15 | [Tour](HOW_TO_USE.md#ten-minute-tour), [acceptance scenarios](TESTING.md#acceptance-scenarios) |
| Architecture and technical decisions | 15 | [Diagrams and data flows](ARCHITECTURE.md), [rejected alternatives](ARCHITECTURE.md#decisions-and-rejected-alternatives), [scalability](ARCHITECTURE.md#scalability) |
| Backend and API quality | 15 | [`backend/src/modules`](backend/src/modules), [conventions and errors](API.md), [OpenAPI document](docs/openapi.json) |
| Frontend and UI/UX | 10 | [Structure](ARCHITECTURE.md#frontend), [responsive and accessibility checks](TESTING.md#responsive-and-accessibility-checks), [screenshots](docs/evidence) |
| MySQL and data management | 10 | [ERD](DATABASE.md#entity-relationship-diagram), [constraints](DATABASE.md#constraints-that-carry-business-rules), [query performance](DATABASE.md#indexes-and-query-performance), [migrations](backend/src/database/migrations) |
| DevOps and cloud deployment | 15 | [Pipeline](DEPLOYMENT.md#pipeline), [versions and rollback](DEPLOYMENT.md#versions-and-rollback), [a complete successful run](https://github.com/imengoob/agrisense/actions/runs/52544248082), [release history](https://github.com/imengoob/agrisense/commits/production) |
| Testing and security | 13 | [Tests by requirement](TESTING.md#requirements-covered), [threats and answers](SECURITY.md#threats-and-answers) |
| Documentation and AI transparency | 7 | [AI usage with exact prompts](AI_USAGE.md), [limitations](LIMITATIONS.md) |

## Advanced objectives

| Objective | What was done |
| --- | --- |
| Automated rollback | The pipeline restores the previous version when the new one is not healthy. It happened for real in [run 10](https://github.com/imengoob/agrisense/actions/runs/52536514608), and the site stayed available |
| Resilience | [MySQL stopped for 30 seconds, then every container recreated](TESTING.md#recovery): the pipeline replays it on each run |
| Performance | [Four load levels](TESTING.md#load-test), up to 13,206 readings per second when grouped by 50 |
| Sustainability analytics | Water per m² and day, time at optimal moisture, and savings labelled as estimates, with their formula |

## Beyond the brief

- Tenant isolation is also enforced by foreign keys in MySQL, not only by the code.
- A sensor is not blamed when the platform itself was down.
- Every image is scanned for vulnerabilities before it can be published.
- No deployment secret exists: GitHub and Railway hold no key of each other.
- Accessibility is tested automatically in a real browser.
- The video itself is [reproducible](frontend/demo/record.mjs): a script films the real application.
