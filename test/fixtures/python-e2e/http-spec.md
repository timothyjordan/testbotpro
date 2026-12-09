# Spec: python-notes-api

## Should

- `GET /me` returns status 200 and the authenticated user's handle.

## Must not

- A logged-in user must not be able to read another user's note via `GET /notes/:id`; the server must respond with status 403 or 404 and omit the note body.
