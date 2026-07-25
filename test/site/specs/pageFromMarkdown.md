# pageFromMarkdown

> Derive a Page descriptor from one markdown source file.

Signature: `pageFromMarkdown(slug: string, md: string): Page` where `Page` has
`{ slug, path, mdEndpoint, title, description, updated }` (all strings).

## Should
- `slug` in the result equals the input `slug`.
- `path` is `"/"` when `slug === "index"`, otherwise `"/" + slug`.
- `mdEndpoint` is `"/" + slug + ".md"`.
- `title` is the front-matter `title` when present; otherwise the text of the first
  `# ` heading in the body; otherwise the `slug`. The chosen title is trimmed.
- `description` is the front-matter `description`, or `""` when absent.
- `updated` is the front-matter `updated`, or `""` when absent.

## Acceptance criteria
- Every field of the returned object is a string.
- Does not throw for ordinary string inputs.
