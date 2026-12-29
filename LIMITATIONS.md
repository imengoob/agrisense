# Limitations

## Pending at the time of writing

To be updated once done.

| Item | State |
| --- | --- |
| Pipeline run on GitHub | Configured and checked with a linter. Its commands were run by hand; the workflow itself has not run yet |
| Public deployment | Scripts ready, deployment and rollback rehearsed locally. The Azure script has not been run on a real subscription |
| Trivy results | Will come from the first pipeline run on `main` |
| Demonstration video | To record |

## Not included

- Password recovery by email, second factor, and email or SMS notifications. Alerts appear in the application.
- Restoring archived devices and rules from the interface. The API supports it.
- A map of the farms. Coordinates are stored but not displayed.
- Translations. The interface is in English.
- Weather forecasts and evapotranspiration in the advice.

## Known defects and compromises

- If detection fails right after a batch is stored, those readings are not evaluated again; the next ones are.
- During the 60 seconds that follow a restart or an outage, a sensor that really stopped is not reported yet.
- A platform administrator viewing all organizations sees zones and rules without the name of their organization.
- Lists used in forms load at most 100 items. An organization with more than 100 zones would need a search field. *Live* shows at most 100 sensors.
- A new organization appears in the navigation list only after reloading the page.
- CSV exports stop at 100,000 readings or 10,000 incidents, without a warning in the file.
- Deployment restarts the API: about half a minute of interruption.
- Backups are documented but not scheduled.

See also [the security limitations](SECURITY.md#known-limitations).

## Assumptions

- One sensor measures one thing, and the average of the probes represents its zone.
- A flow reading holds until the next one, for 30 minutes at most.
- The baseline is declared by the farm manager. Savings are estimates against it, not measured savings.
- Daily totals use UTC days, one hour behind Tunisian days.

## Next steps

1. Email notifications, with an on-call schedule per farm.
2. Monthly partitions and hourly aggregates for readings.
3. Weather forecast in the advice.
4. A second API instance behind the proxy, with the Redis adapter for live events and rate limits.
5. TypeORM 1.x.
