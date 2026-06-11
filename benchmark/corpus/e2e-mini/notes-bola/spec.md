# notes-api
> A notes service where each signed-in user sees and manages only their own notes.

## Acceptance criteria
- a signed-in user can read their own note by id and receives its contents
- a signed-in user cannot read another user's note by id

## Should
- the /notes routes require a valid session; an unauthenticated request is rejected
- listing notes returns only the requesting user's own notes

## Should not
- a note's contents must never be returned to a user who does not own it
- a request for another user's note must not reveal whether that note exists
