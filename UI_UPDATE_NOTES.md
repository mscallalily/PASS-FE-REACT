# PASS DYCI UI update notes

This is the PASS web app (React + Vite) for the Laravel API in `pass-fe-laravel`.

## Visitor approval by Parking Staff (2026-12-07)
- A New Visit Request is always **Pending** after OCR; the visitor sees "Awaiting Parking Staff approval." and no QR pass until Parking Staff approve. Rejections show the reason.
- **Visitor QR Access** (Staff): filters All / Pending / Approved / Active / Completed / Rejected / Expired; columns Visitor Name, Purpose of Visit, Visit Date and Arrival, Vehicle, Plate Number, Driver, Passengers, Documents (Validated / Incomplete, no images), Status, Actions (View Details, Approve, Reject). New requests notify Parking Staff. Approval re-checks license and OR/CR validity for the visit and refuses a second approval or pass. No Admin approval tab.

## Final Admin refinement (2026-12-05)
- **All Users** holds license details (number, expiry, document status, preview, restrictions, correction note); the Admin License Verification tab is gone and its old links open All Users.
- **RFID Inventory:** four cards — Cards Available, To Hand Over, Issued, Inactive Stickers. To Hand Over counts registered, eligible vehicles without a sticker; its list (User Name, Vehicle, Plate Number, Action) uses the existing scan dialog for Assign RFID. The separate Registered stickers table was removed; sticker enrollment stays.
- **Reports and Analytics:** no Group by (charts group by day up to 31 days, by week up to 120, then by month); one Parking category filter (All / Car / Motorcycle) replaces Vehicle type and Parking area; the summary cards under the filters were removed; charts are unchanged.
- **Audit Logs:** columns Date and Time, User, Activity, Status, Action; filters Search, From/To, Activity, Status. Priority review is a table (Activity, User, Date, Status, Action) with Needs review / Reviewed; opening an item never reviews it, Mark as reviewed needs no note, later notes keep the original reviewer.
- **Records & History** was removed; `/app/records/history` opens the Record change history report for the same record.
- **Invite Admin / Staff** has no Account ID field: PASS generates `ADM-000001` / `PST-000001` style IDs.
- Demonstration data: `php artisan pass:demo-data --database=<isolated db>` (see `pass-fe-laravel/SYSTEM_INTEGRATION_TEST_REPORT.md`, section 10).

## Current state (2026-12-05, Phases 1-3)
- **End User - My Vehicle:** one page with the driver's license expiry, Register Vehicle (only here), vehicle cards (make/model, plate, year), Update OR/CR and Update Driver's License modals. Tabs: My Vehicles, RFID Assignment (Plate Number, RFID UID, Assigned Date, Remarks: Not Assigned / Active / Inactive / Suspended / Revoked) and Emergency Release. The Driver and License and Authorization Status tabs were removed.
- **Document updates:** a replacement is checked by OCR and backend validation; a failed or unclear replacement never overwrites the current valid document, and the submit button is locked while a request is in flight.
- **Admin:** simplified navigation; RFID Credentials (no ID column, Revoke inside Actions); RFID Inventory (summary cards open lists in a modal; search, filters, pagination, A-Z sort; stickers are assigned physically, never automatically at registration); Reports and Analytics in one page (15 report categories, 12 charts in colorblind-safe colors); Audit Logs; Settings combines Profile, Account Security, System Settings and Data Backup and Recovery.
- **Backup and recovery:** create, list, download, import and verify signed backups, and check history triggers. Restoring is a server command only (`php artisan pass:backup:restore`, see `pass-fe-laravel/docs/backup-and-recovery.md`); there is no browser restore. Backups do not include the MOCK-SIS database or uploaded documents.
- **Parking:** the layout image, its 139 slot coordinates and `ParkingMap.tsx` / `ParkingMapView.tsx` / `src/lib/parkingStation.ts` are unchanged. Sensor details are shown to Parking Staff (and on the Admin Hardware and Integration page) but not on Admin or End User parking views.

## Phase 4. Parking Staff visitor access and profile

- **Visitor QR Access** is a single Staff sidebar link at `/app/visitors`. The old QR Passes URL redirects there. The old QR Verification URL opens the scanner on the same page.
- The visit table searches visitor names and plates and filters by visit status. It uses server pagination. Entry and exit status comes from the parking transaction linked to the visit. Request review, document checks, and revocation remain contextual actions.
- Staff list and approval responses omit reusable visitor codes. The scanner validates the visitor-presented code using `POST /api/visitors/passes/lookup` and sends it to the existing gate service when Staff records access. Scan results omit the credential. Linked Visitors can still retrieve their own passes. Walk-ins without a linked Visitor account require the existing administrator recovery process.
- **My Profile** shows Personal Information, Account Information, Contact Information, and Password and Account Security on one page. The existing profile and password endpoints serve the same forms.

## Visitor dashboard and OCR requests

The dashboard shows vehicle and QR pass totals. Pending visits still appear with their request status. **New Visit Request** opens directly, including for Visitors with no saved vehicle.

The Visitor enters a purpose, destination, date, arrival and departure times, driver choice, and additional passenger count. The total includes the requesting Visitor once, plus a separate designated driver when applicable. The stored count continues to exclude the driver. A designated driver's name and license stay separate from the requesting account.

The request requires a driver's license, Official Receipt, and Certificate of Registration as JPG or PNG. Each file uses the existing Tesseract readers. The license is checked against the Visitor identity for self-driving. PASS reconciles the OR and CR and checks both license and registration validity through the visit date. Retaking one image preserves the other uploads. The upload results expire after 45 minutes and are bound to the signed-in Visitor and file hash. The final endpoint verifies all three original files. Configure the server's multipart request limit above the total upload size of three 5 MB files.

The three documents are stored privately after submission. Owners can open their own documents, Admins retain document access, and Parking Staff see operational details for approval and physical verification. A request remains pending after OCR. Existing approval, notifications, QR issuance, and gate processing continue. The additive Laravel migration is `2026_12_06_000003_add_visitor_registration_documents.php`.

## Testing
```powershell
cd C:\laragon\www\pass-fe-react
node --test tests/*.mjs      # use the glob; `node --test tests/` does not work here
npx tsc --noEmit -p .
npm run build
```
Browser verification (Phase 3) used headless Microsoft Edge over the DevTools protocol against an isolated copy of the database, never `projectsystem`. Point the dev server at an isolated API with `PASS_API_PROXY_TARGET=http://127.0.0.1:<port>`. Check desktop (1366 px), tablet (820 px) and mobile (390 px) for overflow, cut-off text, modals and role-specific navigation.

Phase 4 verification used headless Edge at desktop and mobile sizes with synthetic records and a synthetic camera feed. Frontend tests passed (149), as did TypeScript, the production build, and all eight isolated concurrency scenarios. The complete Laravel run finished with 704 of 705 tests passing. Its sole failure was the Admin archived record history assertion in `ConsolidatedReportsTest`, which also failed before Phase 4. Local metadata confirmed the immutable record history triggers and the parking, access event, audit, and visitor history triggers were installed.

## Known limitations
- The development gate simulator answers `404` (`/api/dev/simulator`) unless enabled in `config/pass.php`; the browser console shows that request as failed. This is expected.
- Physical RFID reader, gate servo and slot sensors were not exercised by automated or browser tests.
- An account without a role cannot open a session ("The server returned an incomplete session."). Assign a role in User Management.

## Earlier prototype notes (superseded)
The notes below describe the first prototype and are kept for history. The RFID request queue is now backed by Laravel.

## Updates included
- Added an **RFID Requests** tab to the regular user's Vehicle page. A user can select a registered vehicle and submit a request; the UI clearly labels it as temporary demo state and explains that request submission does not assign an RFID.
- Added an **RFID Requests** tab to Admin RFID Access so the admin can review the prototype queue and approve/reject requests separately from RFID assignment.
- Removed hard-coded example RFID/vehicle credential cards from Profile so the profile no longer implies that sample credentials are real.
- Added a note explaining that account approval, vehicle approval, and RFID assignment are separate processes.

## Important limitations
- The request queue is prototype/demo state, not connected to Laravel or a database. Actions reset on refresh.
- The ZIP did not contain the official PASS logo image. `public/branding/` has only a README, so the supplied official logo could not be embedded. Add the original logo asset there and update `src/config/branding.ts` to reference its exact filename; do not use a recreated logo.
- Account auto-verification, notifications, persistent vehicle records, and RFID assignment still require backend integration.
- `npm run build` could not be verified because dependency installation did not complete in this environment (`vite: not found`). Run `npm ci` and then `npm run build` locally.

## Run locally
1. Extract the ZIP.
2. Open a terminal in `pass_mobile_fix`.
3. Run `npm ci`.
4. Run `npm run dev`.
