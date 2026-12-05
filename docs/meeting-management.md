# Meeting management

The admin calendar imports all appointments from the configured Microsoft Bookings business. Native website submissions retain their original references and submitted details. Microsoft-only bookings receive stable private references. Two appointments for the same email remain separate, with a possible-duplicate label.

Changes are detected when the calendar refreshes and by the scheduled sync described below. Rescheduling retains the confirmed-at-booking state and adds a separate history event with previous and new Dubai times. History begins when this feature is activated; Microsoft does not supply a complete historical rescheduling log.

Create, edit and reschedule currently support the configured free 30-minute consultation service. Other services can be imported, viewed, joined and cancelled; the admin explains when scheduling/details must be changed in Microsoft Bookings. Cancellation requires a reason and explicit acknowledgement when customers share a meeting. Admin-arranged meetings record administrator authorization, without inventing visitor consent.

Admin rescheduling defaults to a custom Dubai date and time. It permits any future minute, including outside public working hours, lead times and advance limits, while retaining the meeting's duration and assigned staff. Overlapping Bookings appointments for that staff require an explicit acknowledgement before Microsoft is updated. The available-slot picker remains an alternative. Public bookings retain their existing availability checks and cannot use this administrator override.

## New meeting options

The New Meeting modal defaults to **Meet now**, with **Choose any date and time** and **Available booking slots** as alternatives. Meet now and custom creation bypass public slot availability, support a selected duration and preserve Dubai time. Fixed-slot meetings use the configured service duration and recheck the signed slot before creating an appointment. An empty date never prevents switching to Meet now or custom time.

Attendee invitations are off by default. Link-only meetings use the real configured Bookings staff host as the internal booking contact, with customer email confirmation, SMS, customer reminders and customer self-management disabled. The host must have a valid email in Microsoft Bookings; no fake visitor or placeholder phone is created. Microsoft may still update or notify the host's own calendar. If an attendee invitation is enabled, only the attendee's email is required; name, phone and company are optional, and consultation questions are omitted. These are administrator-arranged meetings, not visitor consent records.

Quick meetings are separate private appointments with capacity one, so they cannot be joined through the public service's group availability. They appear under their meeting title in the admin, with Join, Copy meeting link, Copy invitation, rescheduling and cancellation. The existing detailed-contact editor remains for ordinary consultation records. Quick meeting titles and contacts are retained on the admin record; no automated change introduces additional attendees. Creation uses the existing Bookings app permissions, not a separate Teams/Calendar API permission.

Every creation is claimed under a private request reference before submitting to Microsoft. Retrying an uncertain response reads for confirmation instead of creating a duplicate. A short read-only retry handles delayed Teams join URLs; if Microsoft has not supplied a URL yet, the admin is told to refresh the saved meeting rather than create another one. Test creation and notification requests use mocks; live verification does not add appointments or send test invitations.

## Branded links and invitations

Copy meeting link returns `https://talkthetaste.com/meeting/<48-character private token>`. Its token is deterministic from the complete Microsoft join URL and appointment identifier. A numeric Teams meeting ID is not used as a public lookup key because it is not secret and does not contain all Teams access parameters.

The route checks the current appointment and cancellation state, then redirects directly to the exact HTTPS Teams URL. No public meeting directory or customer details are exposed. Changed URLs and cancelled/deleted meetings stop redirecting. Microsoft still controls the Teams meeting's actual expiry and admission policy. A Microsoft outage produces a temporary unavailable response, never a guessed URL.

Copy invitation includes the service, date, Dubai time, branded link and a short Teams instruction. Separate meeting IDs/passcodes are included only if returned by Microsoft; Graph Bookings often provides only the full join URL. New meetings send Microsoft's normal attendee confirmation email as well.

## Background sync deployment

1. Deploy the Pages changes, including `functions/api/internal/booking-sync.js` and the `/meeting/[code]` function, using the existing `BOOKING_DB` binding.
2. Generate one random secret of at least 32 characters. Configure it as `BOOKING_SYNC_SECRET` in the **production Pages** environment and in the `ttt-booking-sync` Worker. Keep it out of Git and logs. Do not copy the Microsoft or CallMeBot credentials into this Worker.
3. Deploy `workers/booking-sync/wrangler.toml`. It runs every minute and calls the private Pages endpoint using that secret. Cron activation can take several minutes. Check its execution logs and the admin's Last synced status after activation.
4. Run the first successful calendar sync before relying on change alerts. Existing appointments are imported quietly; subsequent new external bookings, reschedules, attendee changes and cancellations produce WhatsApp alerts through the existing CallMeBot configuration.

Sync uses a database lock and rate limit. A missing appointment needs direct Microsoft 404 responses in two successful scans at least a minute apart before it is marked cancelled. Provider failures do not cancel meetings. A WhatsApp queue acknowledgement is recorded, not presented as proof of delivery. Ambiguous notifications and Microsoft writes are never automatically submitted twice.

Microsoft permissions: Graph **application** permissions `Bookings.Read.All`, `BookingsAppointment.ReadWrite.All` and `Bookings.ReadWrite.All`, with administrator consent. The app uses existing server-side credentials only.

## Local review

After `npm run build`, run `node tests/meeting-preview.cjs`. Open `http://localhost:4500/admin.html`; the local-only password defaults to the existing preview password `admin2026` (override with `LOCAL_ADMIN_PASSWORD`). This preview uses disposable sample data and mocks Microsoft entirely. It cannot send real WhatsApp alerts, create real appointments, or join a real meeting. Its generated branded production links become usable only after production deployment with the real meeting data.

For an ordinary local server, use `npm run dev`. Microsoft operations require separately configured server-side credentials; the test preview never retrieves production secrets.

Verification: booking API/admin/management tests, meeting calendar/operations/runtime tests, and the admin browser tests in Chromium and WebKit. The runtime test executes the import, D1 queries, reschedule and redirect in Cloudflare workerd without contacting Microsoft.
