---
"create-easy-cms": minor
---

The Booking template (`--template booking`, and in Studio) moves bookings from requested to confirmed to done, or cancelled, with a state machine, and a staff member's time can't be booked twice.

- Confirming holds the booking's time in a hidden `slot-holds` collection, a row per 15 minutes, unique per staff member. It runs in the transition's transaction, so of two overlapping confirms one wins and the other stays a request, with "This time is already booked for this staff member". Cancelling or deleting a booking gives the time back.
- A request for a staff member's time that is held already is refused when it is saved.
- `endsAt` is worked out from the service's minutes and is the calendar's end. Bookings start on the quarter hour, and services last a multiple of 15 minutes.
- Only the front desk (`reception`) and admins confirm, complete and cancel. A confirmed booking's time, staff member and service are locked: to move it, cancel it and book again.

The guide [Build a booking system](https://easycms.dev/guide/build-a-booking-system) walks through it.
