# buildEvent

> Build the GA4 Measurement Protocol request body for one event.

Signature: `buildEvent(clientId: string, name: string, params: Record<string, string|number|boolean>): { client_id: string, events: Array<{ name: string, params: object }> }`

## Should
- Return an object whose `client_id` equals the given `clientId`.
- `events` is an array of length 1 whose single element has `name` equal to the given `name`
  and `params` equal to the given `params`.

## Acceptance criteria
- Returns an object with a string `client_id` and a length-1 `events` array.
- Does not mutate `params`; does not throw.
