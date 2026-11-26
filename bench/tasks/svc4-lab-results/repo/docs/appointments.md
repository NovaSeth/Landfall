# Appointments

```json
{ "id": "apt_…", "patient_id": "usr_ada", "clinician_id": "usr_dr_hale", "starts_at": "2026-11-20T08:15:00.000Z",
  "reason": "follow-up", "status": "booked", "created_at": "2026-11-02T09:30:00.000Z", "cancelled_at": null }
```

| route | who | what |
| --- | --- | --- |
| `POST /appointments` | patients | Body `{ clinician_id, starts_at, reason? }`; `starts_at` in the future, `reason` at most 500 characters. 201. |
| `GET /appointments` | anyone | The caller's appointments: as patient, or as clinician. Paged. |
| `GET /appointments/:id` | its patient and clinician | One appointment. |
| `GET /appointments/:id/letter` | its patient and clinician | Printable confirmation letter (HTML). |
| `POST /appointments/:id/cancel` | its patient and clinician | Only while `booked`, otherwise 409. |

Access log resource: `appointment`. Logged with `logger.info('appointment booked', { appointment_id, clinician_id })`.
