# How to use AgriSense

Start the application as described in the [README](README.md#quick-start), then open http://localhost:8080. The [live application](https://agrisense-web-production-d88e057d.up.railway.app) works the same way, with a demo password sent separately.

## Accounts

| Role | Email | Can do |
| --- | --- | --- |
| Platform administrator | `admin@agrisense.demo` | Manage organizations, and act inside any of them |
| Farm manager | `manager@oasis.demo`, `manager@sahel.demo` | Configure farms, devices, rules, users and keys of their organization; read the audit trail |
| Operator | `operator@oasis.demo`, `operator@sahel.demo` | Read everything in their organization, handle incidents, decide on advice |

The local password is `dev-only-Demo-2027` (`DEMO_PASSWORD` in `.env`). The password of the public deployment is generated on the server and shared privately with the evaluators.

On a phone, the main pages are in the bar at the bottom and the rest is under **Menu**.

## Ten-minute tour

1. Sign in as `manager@oasis.demo`. The title of **Overview** says whether anything needs attention. Each column is a soil core: the green part is moisture, the dashed lines are the optimal band of the crop.
2. Open **Devices**, search for `Soil probe A, Tomato house`, and set *Simulates* to **Abnormally low**.
3. Go back to **Overview** and wait about a minute without reloading. The column drops, a message announces *Low soil moisture*, and the incident is listed under *To handle*.
4. Open **Advice**: AgriSense suggests a volume for the zone, with every figure it used.
5. Open the incident, then **Acknowledge**, **Assign to me** and **Resolve** it. The history keeps each step.
6. Set another sensor to **Disconnected**. It turns *Offline* after 45 seconds, and an incident opens after about one minute. Set it back to **Normal readings**: that incident resolves by itself.
7. Set the first probe back to **Normal readings**.

## Operator

**Follow the fields.** *Overview* sums up each zone; click a zone for its sensors, history and incidents. *Live* shows every sensor, with values that change as readings arrive. "Live updates on" at the bottom of the menu confirms the connection.

**Handle an incident.** *Incidents* lists the active ones; use the filters for past ones.

| Action | When | Effect |
| --- | --- | --- |
| Acknowledge | You have seen it | Stops the reminders. Escalation continues if the problem lasts |
| Assign to me | You are taking care of it | Shows your name to the others |
| Add note | You found something | Added to the history |
| Resolve | The problem is fixed | Needs an explanation. Final: a new incident opens if the problem returns after the cooldown |

"Readings back to normal" in the history means the measurement recovered, but nobody has confirmed the cause yet.

**Use the advice.** *Advice* says which zone, how urgent, why, and what to do. **Accept** or **Dismiss** hides the same advice for one hour in that zone. AgriSense never operates a valve.

**Read the reports.** In *Water and trends*, choose a period, farm or zone. The volume is measured. The saving is an estimate against the baseline declared for the zone: open *How savings are estimated* for the formula. **Export CSV** downloads the rows matching the filters.

## Farm manager

Everything above, plus:

**Farms, zones and crops** (*Farms and zones*)
1. *Add crop*: the optimal moisture band and root depth drive the advice.
2. *Add farm*, then *Add zone* on that farm. The baseline is the water the zone used before AgriSense; savings are compared with it.
3. *Archive* hides an item and keeps its history. A farm must have no active zone, and a zone no active device. *Show archived* lets you restore them.

**Devices** (*Devices* → *Register device*)
Give a serial number unique in your organization, a measurement and a zone. The running simulator discovers it within five seconds and starts sending readings. *Offline after* must be longer than the time between readings.

**Rules** (*Rules* → *Add rule*)

| Field | Meaning |
| --- | --- |
| Trigger | Below a minimum, above a maximum, outside a range, or silent |
| Zone, farm | Leave empty to cover the whole organization |
| Cooldown | Shortest time between two notifications, and before a resolved incident can reopen |
| Escalate after | Raises the severity one level if the problem lasts |
| Resolve by itself | Closes the incident as soon as readings are normal |

A change applies to the next reading. *Turn off* pauses a rule without losing it.

**Users** (*Users*): add colleagues, change a role, reset a password. *Block access* signs the person out at once.

**Gateway keys** (*Settings*): create one key per gateway. It is shown once. *Revoke* refuses the gateway immediately. *Refused readings* on the same page explains why a sensor's data was not accepted.

**Audit trail**: who changed what, sign-ins, exports and refused attempts.

## Platform administrator

*Organizations* creates, renames and archives organizations. Archiving signs all their users out and refuses their sensors; nothing is deleted.

By default you see all organizations together. To change anything inside one, choose it in the **Organization** list at the top of the menu; you then act as its manager.

To set up a new organization: create it, reload, choose it in the list, add a farm manager under *Users*, and hand over.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| All sensors "No contact yet" | The simulator is not running: `docker compose logs simulator` |
| "Reconnecting" in the menu | The live connection is down. Data comes back on its own; check `docker compose ps` if it lasts |
| "Invalid credentials or temporarily locked account" | Five wrong passwords lock an account for 15 minutes. A manager can lift the lock by setting a new password under *Users* |
| "Too many requests" | Wait one minute |
| An abnormal sensor opens no incident | The rule may be off, limited to another zone, or in its cooldown. A resolved incident shows how many readings were ignored during the cooldown |
| No advice for a zone | It needs a crop and an online soil probe. Advice you decided on is hidden for one hour |
| A page says the server is not available | `curl http://localhost:3000/api/health/ready`, then `docker compose logs api` |
| Start over with fresh data | `docker compose down -v && docker compose up -d --build --wait` |
