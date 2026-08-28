# absoluteUrl

> Join a site origin and an absolute path with exactly one slash between.

Signature: `absoluteUrl(siteUrl: string, path: string): string`

## Should
- Remove any trailing slash(es) from `siteUrl`, then concatenate `path` directly onto it.
- For `siteUrl = "https://x.dev"` and `path = "/"`, return `"https://x.dev/"`.
- For `siteUrl = "https://x.dev/"` and `path = "/a"`, return `"https://x.dev/a"`.
- For `siteUrl = "https://x.dev///"` and `path = "/a"`, return `"https://x.dev/a"`
  (all trailing slashes removed, exactly one from `path`).

## Acceptance criteria
- Returns a string.
- The result contains the path exactly once at the end.
- Does not throw for ordinary string inputs.
