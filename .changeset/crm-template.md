---
"create-easy-cms": minor
---

The CRM template (`--template crm`, and in Studio) keeps the calls, meetings, notes and emails on each deal and contact, and a deal in proposal emails its quote.

- `activities`: a call, meeting, note or email on a deal, a contact or both (one of them at least). A deal's page and a contact's page list theirs, newest first, with a `join` field, and **Create Activity** adds one with the deal or contact filled in. An activity on a deal is its contact's too.
- **Send quote** on a deal in proposal asks for a message, emails it to the deal's contact and logs it as an email activity. It can be sent again. Without a contact, or when the contact has no email address, the button is greyed out and says why.
- The template sets `email: consoleEmail()`, which prints emails in the server's log. The guide shows how to send them with SMTP.

The guide [Build a CRM](https://easycms.dev/guide/build-a-crm) adds a step for each.
