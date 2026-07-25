// Type contract for the pure agent-readable builders. The runtime lives in
// agentReadable.mjs; this sidecar gives tsc and testbotpro the public contract.

export interface Page {
  /** filename without ".md" (e.g. "index") */
  slug: string;
  /** canonical site path: "/" for index, "/<slug>" otherwise */
  path: string;
  /** markdown endpoint path: "/<slug>.md" */
  mdEndpoint: string;
  /** page title (front-matter title, else first "# " heading, else slug) */
  title: string;
  /** page description (front-matter description, else "") */
  description: string;
  /** ISO date the page was last updated (front-matter updated, else "") */
  updated: string;
}

export interface Site {
  name: string;
  url: string;
  tagline: string;
}

export interface FrontMatter {
  data: Record<string, string>;
  body: string;
}

export interface Source {
  slug: string;
  content: string;
}

/**
 * Parse a leading `---`-delimited front-matter block of simple `key: value` lines.
 * Returns empty data and the unchanged body when there is no front matter.
 */
export function parseFrontMatter(md: string): FrontMatter;

/** Derive a Page descriptor from one markdown source. */
export function pageFromMarkdown(slug: string, md: string): Page;

/** Build the ordered page list: "index" first, then slugs alphabetically. */
export function collectPages(sources: Source[]): Page[];

/** Join a site origin and an absolute path with exactly one slash between. */
export function absoluteUrl(siteUrl: string, path: string): string;

/** Render llms.txt: H1 name, blockquote tagline, Pages links, markdown endpoints. */
export function buildLlmsTxt(site: Site, pages: Page[]): string;

/** Render the human/agent markdown sitemap. */
export function buildSitemapMd(site: Pick<Site, "name" | "url">, pages: Page[]): string;

/** Render the XML sitemap of canonical page URLs with lastmod. */
export function buildSitemapXml(site: Pick<Site, "url">, pages: Page[]): string;
