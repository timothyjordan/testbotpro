# isExternalRef

> Is `url` a resource reference to a host not in `allowedHosts`?

Signature: `isExternalRef(url: string, allowedHosts: string[]): boolean`

## Should
- Return `false` for an empty or whitespace-only string, and for any URL beginning with
  `data:`, `blob:`, or `#` (case-insensitive).
- For a protocol-relative URL (`//host/path`), take `host` as the text after `//` up to the
  first `/`, `?`, or `#`, and return `true` iff that host is not in `allowedHosts`.
- For an absolute `http://` or `https://` URL, take the host the same way and return `true`
  iff it is not in `allowedHosts`.
- For any other (relative) reference, return `false`.
- Host matching is case-insensitive on both sides.

## Acceptance criteria
- Returns a boolean and does not throw for string inputs.
- A host that IS in allowedHosts yields `false` (internal); one that is not yields `true`.
