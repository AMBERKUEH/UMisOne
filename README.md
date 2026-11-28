# SIXT World · Trip Planner

An authenticated traveler can describe their group and starting city, get nearby destinations from a persistent geographic catalog, and use the SIXT stage service to find a rental that fits the party. The LLM gateway handles conversation. SIXT supplies stations, offers, booking terms and reservation results.

For this prepared workspace, run the following in PowerShell from this folder, then open [SIXT World](http://127.0.0.1:8000/). Use section 8 for a fresh installation.

The home page is your supplied HTML, with every byte outside its script elements preserved. Its scripts load destinations, avatar settings, rewards, stories and bookings from the API. Account login and registration use `/application?returnTo=original` and return to the original world. JWT access and rotating refresh tokens are stored in `localStorage`. These are traveler account credentials; the LLM gateway has no frontend credential fields.

The current **AI Book** dialog runs **SIXT Adventure Match**, a curated client-side experience. It supports one-day routes from Zurich, Munich and Berlin, with sample prices and vehicle categories. Locking a chapter credits coins, XP and passport stamps to browser storage; it does not create a SIXT reservation. See [ADVENTURE-MATCH.txt](ADVENTURE-MATCH.txt) for the full flow and limits. The backend `/trips/{trip_id}/concierge` endpoint remains available separately for LLM-assisted rental discovery through the SIXT MCP stage service, but the Adventure Match dialog does not call it.

New starting cities are discovered automatically during a planner message. If the destination catalog has no entries for the extracted city, `app/discovery.py` resolves it through Open-Meteo's GeoNames-backed geocoding API and imports up to 60 real recreational places within 100 km from the corresponding GeoNames country archive. Records retain coordinates and attribution. Country downloads are cached for seven days in `data/geonames/`; no API key is required for this development lookup. Initial discovery can take about a minute. Ambiguous cities ask for a country, and provider failures return an error without inventing destinations or changing the trip. Public provider coverage and availability still determine which locations can be resolved. This uses the public development services; check their current terms and service capacity before a production deployment.

SIXT MCP supplies rental stations, vehicles, prices and booking operations, rather than sightseeing records. The planner's new-city discovery and the MCP rental search are separate real integrations. Zurich and Vienna were tested from empty catalogs; the SIXT Zurich Airport flow was tested through a priced, unconfirmed booking summary. Booking still requires dates, a serviceable station and explicit agreement to the provider's terms.

The original booking dialog collects a trip request. After the AI saves its recommendations, its booking button opens `/application#rentals` for the required station, date, driver, price and terms steps that the original HTML does not contain. Rental completion comes from the provider, and the original demo completion control now opens saved bookings. No coupon or NFC redemption service was supplied, so those controls do not manufacture discounts or successful transactions. The original Three.js and Tailwind CDN dependencies remain and require an internet connection.

Opening `web/original.html` directly redirects to `http://localhost:8000/` so authentication and API calls share one origin. Start the server first. Keep using the same hostname (`localhost` or `127.0.0.1`), because browser storage belongs to that hostname. When updating a running server without `--reload`, press Ctrl+C and restart the command below.

~~~powershell
.\.venv\Scripts\python.exe -m app.db
.\.venv\Scripts\python.exe -m uvicorn app.main:app --port 8000
~~~

## 1. Folder structure

```text
trip-planner/
├── .env.example
├── .gitignore
├── README.md
├── constraints.txt
├── requirements.txt
├── requirements-dev.txt
├── web/
│   ├── original.html
│   ├── original-api.js
│   ├── original-actions.js
│   ├── index.html
│   ├── app.css
│   ├── app.js
│   ├── explorer.css
│   ├── explorer.js
│   ├── rentals.css
│   ├── rentals.js
│   ├── social.css
│   └── social.js
├── app/
│   ├── __init__.py
│   ├── auth.py
│   ├── concierge.py
│   ├── auth_routes.py
│   ├── config.py
│   ├── db.py
│   ├── import_places.py
│   ├── main.py
│   ├── middleware.py
│   ├── quota.py
│   ├── rental_routes.py
│   ├── rentals.py
│   ├── social.py
│   ├── sixt.py
│   ├── trip_routes.py
│   └── trips.py
├── migrations/
│   ├── 001_platform.sql
│   ├── 002_auth.sql
│   ├── 003_trips.sql
│   ├── 004_rentals.sql
│   ├── 005_gateway_quota.sql
│   ├── 006_trip_destination.sql
│   ├── 007_social.sql
│   └── 008_jwt.sql
│   └── 009_concierge.sql
└── tests/
    ├── conftest.py
    ├── test_auth.py
    ├── test_platform.py
    ├── test_quota.py
    ├── test_rentals.py
    ├── test_social.py
    ├── test_trips.py
    └── test_web.py
```

## 2. Database schema

The full schema is in the [SQL migrations](migrations/). The application uses SQLAlchemy 2 and SQLite on local persistent storage. The rate limiter uses the ORM. Domain services execute parameterized SQL through the same engine. Each migration is applied in a transaction and recorded with a SHA-256 checksum. Add a new numbered file for future schema changes.

| Tables | Relationship and invariant |
| --- | --- |
| Users, sessions, refresh history | A normalized email identifies one account. Each login creates an independent session. Rotation and replay checks are atomic. |
| Trips, messages, destinations, suggestions | A traveler owns a trip. A suggestion references a catalog row. A message pair and the corresponding change in trip facts commit together. |
| Rental searches and draft leases | A search belongs to a trip. Each selection references information supplied by SIXT. The booking service checks the current party size before accepting an offer. |
| Bookings and booking events | A booking belongs to one user. The database records its provider identifiers, transition state, revision and the provider's response. |
| Rate windows and gateway usage | Shared counters enforce admission limits across worker processes using the same database file. |
| Driver profiles, visits, stories and votes | The traveler owns their avatar and posts. A destination links plaza visits, photos and shared trip details. |
| Claims, gear catalog and purchased gear | Eligibility comes from saved activity. Each traveler can claim a mission once and equip items they own. |

The schema includes foreign keys, uniqueness constraints, JSON and numeric checks, and lookup indexes. Connections enable foreign keys. WAL allows readers to continue while a writer commits.

## 3. Environment setup

Copy [.env.example](.env.example) to `.env`. Install [requirements.txt](requirements.txt) for the service or [requirements-dev.txt](requirements-dev.txt) for the service and tests. [constraints.txt](constraints.txt) pins the tested dependency versions.

| Setting | Purpose |
| --- | --- |
| `DATABASE_PATH` | Path to the SQLite file. Relative paths resolve against the project root. |
| `CORS_ORIGINS` | Comma-separated browser origins, including scheme and port. The example also permits the opaque `null` origin for local-file development; remove it when deploying. Served HTML calls the same origin. |
| `LLM_API_KEY` | Private SIXT gateway credential. Set it in `.env` locally or in the deployment's secrets manager. |
| `LLM_BASE_URL`, `LLM_MODEL` | The example uses the gateway and model shown in the challenge brief. Use a model enabled for your key. |
| `SIXT_MCP_URL` | The challenge's streamable HTTP staging endpoint. The LLM credential is used only by the language gateway client. |
| `REQUESTS_PER_MINUTE`, `AUTH_REQUESTS_PER_MINUTE`, `PLANNER_REQUESTS_PER_MINUTE` | Per-IP request limits. Shared gateway quotas also cap model traffic across clients. |

## 4. Core middleware and utilities

- [db.py](app/db.py) opens and closes connections, manages transactions, and checks the database schema at startup.
- [auth.py](app/auth.py) hashes passwords with scrypt, verifies bearer credentials against the database and enforces roles. Signed JWT access tokens last 15 minutes and are checked against the active session. Each database generates its own signing secret on migration. Refresh rotation supports a 30-day session. Replaying an old refresh credential revokes that session.
- [middleware.py](app/middleware.py) enforces body limits, rate limits, request IDs and security headers. [quota.py](app/quota.py) accounts for model calls before dispatch and returns a retry time when the gateway budget is full.
- Pydantic models reject unknown request fields. Global error handlers return a `detail` and request ID, with field locations on validation failures. FastAPI awaits async controllers and dispatches synchronous controllers to its thread pool. [sixt.py](app/sixt.py) wraps async MCP calls with deadlines and provider error translation.
- `GET /health` queries the migrated database. Authentication failures return 401, permission failures 403, and stale edits or invalid state transitions 409. Respect `Retry-After` on 429 and 503 responses.

## 5. Controllers and services

**Identity.** [auth.py](app/auth.py) handles registration, login, refresh, logout and user management. Public registration assigns the user role. Administrators manage accounts. Changing a password, email or role invalidates existing sessions. Bootstrap the first administrator using the local CLI in section 8.

**Conversation.** [trips.py](app/trips.py) sends the user's message, saved facts, recent history and relevant catalog entries to the SIXT language gateway using its OpenAI-compatible SDK interface. It validates the reply, discovers real places when the starting city is new, looks up destination IDs in SQLite and saves the resulting facts, recommendations and transcript. A shared request UUID lets the frontend safely retry a completed message. A missing key, malformed reply or upstream failure leaves the previous trip intact. The catalog can start empty. Administrators can also add listings through the API or use the geographic import below.

**Rental.** [rentals.py](app/rentals.py) handles provider searches and reservation transitions. The SIXT MCP SDK obtains live station choices, selections, offers, driver requirements and prices. The server supplies the party size from the user's trip. A user can confirm only after retrieving the booking summary and explicitly accepting its price and terms. Cancellation requires a lookup, a cancellation quote and a separate confirmation.

## 6. API routes

The running API serves the complete machine-readable request schemas at `GET /openapi.json`. All domain routes require `Authorization: Bearer <access_token>`. Registration, login, refresh, schema and health are public.

| Methods | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout` | Register, issue credentials, rotate credentials, revoke the current session |
| GET | `/users/me` | Current account |
| GET, POST | `/users` | Admin list and create |
| GET, PATCH, DELETE | `/users/{id}` | Read, edit or delete an account within role boundaries |
| GET, POST | `/destinations` | Page through the catalog or create a listing as admin |
| GET, PATCH, DELETE | `/destinations/{id}` | Read a listing or manage it as admin |
| GET, POST | `/trips` | List your trips or create one, including an empty trip |
| GET, PATCH, DELETE | `/trips/{id}` | Retrieve, revise or delete your trip |
| GET, POST | `/trips/{id}/messages` | Read the transcript or send a conversational turn |
| POST | `/trips/{id}/rental-searches/locations` | Search for pickup or return stations by text |
| POST | `/trips/{id}/rental-searches/selections` | Select an ID found in a previous location search |
| POST | `/trips/{id}/rental-searches/offers` | Search by selected stations, dates, times and current party size |
| GET | `/trips/{id}/rental-searches`, `/trips/{id}/rental-searches/{search_id}` | Read saved searches and results |
| GET, POST | `/bookings` | List bookings or create a draft from an actual offer |
| GET, PATCH, DELETE | `/bookings/{id}` | Read, rename or remove an eligible local booking record |
| POST | `/bookings/{id}/{action}` | Advance the booking using one of the actions below |

**From station search to a draft**

1. Send `query` to `locations`. Display the returned station choices. Send the local search `id` as `source_id` and the user's chosen provider `location_id` to `selections`. For a city result, show its nearby branches and select the branch in a subsequent request.
2. Send `pickup_selection_id` and `return_selection_id` using the local selection IDs, together with `pickup_date`, `return_date`, `pickup_time` and `return_time`. For a round trip, use the same selection ID twice. Dates use YYYY-MM-DD and times use HH:MM.
3. Send the local offer search `id` as `search_id` and the chosen SIXT `offer_id` to `POST /bookings`. Retain the returned local booking `id`. Each booking response carries a `step`, `revision` and provider `result`.
4. Use `mileage-options` and, when needed, `mileage` with the selected `plan_number`. Use `protection-options` then `protection` with the selected `packages`. Use `extras-options` then `extras` with the chosen `product_options`. Each extra contains a returned `charge_code` and `quantity`. Users can choose no optional extras.
5. Use `summary` and show its terms, price, driver details and pickup information. If required, use `driver` to fill missing fields, then fetch a new summary. On the staging system use test driver details.
6. After explicit agreement, send `confirmed: true`, `summary_revision`, `agreed_total_price` exactly as returned, and `consent_ids` to `confirm`. A successful provider response supplies the reservation identifier.
7. For an existing reservation, use `lookup` with the driver's last name and email, then `cancellation-quote` if the traveler requests cancellation. Display its cost. Only after agreement send the matching `quote_revision`, amount, currency, driver details and `confirmed: true` to `cancel`. Deleting a local draft is distinct from cancelling a reservation.

**Interrupted provider calls.** After a failed final call, read the booking again. An expired in-flight confirmation can become `confirmation_unknown`. Contact SIXT with the original draft and driver details to establish whether a reservation exists before booking again. For `cancellation_unknown`, use the read-only `lookup` action with the booking's driver details. The service records cancellation once SIXT verifies it. This handles the case where SIXT processed a request but the connection broke before the response reached your server.

**Web app.** Open the server root in a browser. Register or sign in with your traveler account to use the globe, trip conversation, rental search, plaza, avatar, and rewards. The client calls the authenticated API on the same origin. The language gateway key stays on the server. The plaza records actual visits, posts and votes. Reward claims and inventory purchases are stored per account.

## 7. Server entry point

[main.py](app/main.py) assembles the route modules, verifies migration checksums on startup and registers error handling, CORS, request limits, security headers and the health endpoint. Serve `app.main:app` with Uvicorn. Separate deployments that share a SIXT key must coordinate gateway quotas or use independent credentials.

## 8. Setup and run

Use Python 3.11 on Windows. Open PowerShell beside the extracted `trip-planner` folder.

```powershell
Set-Location .\trip-planner
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
Copy-Item .env.example .env
notepad .env
```

Set `LLM_API_KEY` in that local file. Initialize the database, import locations around Munich, and start the API.

```powershell
.\.venv\Scripts\python.exe -m app.db
.\.venv\Scripts\python.exe -m app.import_places --country DE --origin-id 2867714 --origin-name Munich --radius-km 100 --limit 60
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-proxy-headers --no-server-header
```

The importer downloads the country's current geographic extract and selects eligible nearby lakes, mountains, museums, castles, parks, waterfalls, zoos and beaches. The radius uses straight-line distance. Repeat the command with the country and GeoNames ID of another starting city to extend coverage. Use `--archive` with a downloaded country ZIP for offline imports. Place descriptions carry the source URL and CC BY 4.0 attribution. Preserve that attribution when displaying imported results. [GeoNames data and license](https://www.geonames.org/export/)

In another PowerShell window in the project folder, check readiness. To enable catalog management in the UI, create the first administrator using an email you control and the private password prompt.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/health
$adminEmail = Read-Host 'Administrator email'
.\.venv\Scripts\python.exe -m app.auth --email $adminEmail
```

**Try the complete planner request.** Enter a fresh traveler email and a password between 12 and 128 characters. The key stays on the server. The result includes the trip facts, transcript and destination coordinates.

```powershell
$api = 'http://127.0.0.1:8000'
$email = Read-Host 'Traveler email'
$secret = Read-Host 'Traveler password' -AsSecureString
$account = @{email=$email; password=[System.Net.NetworkCredential]::new('', $secret).Password} | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$api/auth/register" -ContentType 'application/json' -Body $account | Out-Null
$session = Invoke-RestMethod -Method Post -Uri "$api/auth/login" -ContentType 'application/json' -Body $account
Remove-Variable account,secret
$headers = @{Authorization="Bearer $($session.access_token)"}
$trip = Invoke-RestMethod -Method Post -Uri "$api/trips" -Headers $headers -ContentType 'application/json' -Body '{}'
$message = @{content='There are five of us in Munich. Where could we go for a lake day?'; request_id=[guid]::NewGuid().ToString()} | ConvertTo-Json
$reply = Invoke-RestMethod -Method Post -Uri "$api/trips/$($trip.id)/messages" -Headers $headers -ContentType 'application/json' -Body $message
$reply | ConvertTo-Json -Depth 8
```

**Verification.** Run `.\.venv\Scripts\python.exe -m pytest -q`. Tests create their own SQLite files. For the explicitly billable, two-turn LLM check, set `RUN_LIVE_LLM=1`, configure your gateway credentials and run `python -m pytest tests/test_trips.py -k live_conversation` using the project interpreter.

To exercise the actual SIXT stage API through the local rental endpoints, set `$env:RUN_LIVE_SIXT = '1'` and run `.\.venv\Scripts\python.exe -m pytest -q tests/test_rentals.py`. The live test stops at an unreserved draft. Return to the offline suite with `Remove-Item Env:RUN_LIVE_SIXT`.

To verify automatic discovery from completely empty databases for Zurich and Vienna, set `$env:RUN_LIVE_DISCOVERY = '1'` and run `.\.venv\Scripts\python.exe -m pytest -q tests/test_discovery.py`. This makes two billable LLM calls plus real geographic-service requests. Afterwards run `Remove-Item Env:RUN_LIVE_DISCOVERY` to return to the offline suite.

**Deployment.** Use a dedicated OS account, local durable storage and a TLS-terminating reverse proxy. Keep the database, WAL files, backups and environment file private to the service account. Configure exact browser origins. When deploying behind a proxy, enable forwarded headers only for that proxy's trusted IP, so IP limits apply to the intended client. Back up the live database with SQLite's online backup API or stop the service before making a consistent file copy. The supplied SIXT integration targets the challenge staging system. Real customer reservations require approved production service access and verification of its contract.
