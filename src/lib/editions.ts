import type { MarkdownInstance } from 'astro';
import { documents } from './documents';

type EditionFields = {
  title: string;
  version: string;
  released: string;
  change: string;
  draft?: boolean;
};

function edition(markdown: MarkdownInstance<EditionFields>) {
  const { title, version, released, change, draft } = markdown.frontmatter;
  if (draft || !title || !change || !/^v\d+\.\d+\.\d+$/.test(version) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(released)) {
    throw new Error('Missing or invalid public edition metadata');
  }
  return { title, version, released, change, markdown, href: `/editions/${version}/` };
}

const canon = documents.find((doc) => doc.slug === 'canon');
if (!canon) throw new Error('Missing public canon');
export const current = edition(canon.markdown as MarkdownInstance<EditionFields>);

// Before the next release, move the previous public manuscript to editions/vX.Y.Z.md.
const archived = import.meta.glob<MarkdownInstance<EditionFields>>('../../editions/v*.md', { eager: true });
const history = Object.entries(archived).map(([path, markdown]) => {
  const item = edition(markdown);
  if (!path.endsWith(`/${item.version}.md`)) throw new Error(`Wrong edition filename: ${path}`);
  return item;
});
export const editions = [current, ...history.sort((a, b) => b.released.localeCompare(a.released) ||
  b.version.localeCompare(a.version, 'en', { numeric:true }))];
if (new Set(editions.map((entry) => entry.version)).size !== editions.length) {
  throw new Error('Duplicate public edition');
}

// Keep superseded chapters apart from the active search, feed and subject tree.
// Add a copy of each chapter before revising it. Unchanged chapters stay shared.
const snapshots = import.meta.glob<MarkdownInstance<{ title: string; draft?: boolean }>>([
  '../../editions/v*/*/*.md',
  '!../../editions/**/private/**', '!../../editions/**/templates/**', '!../../editions/**/.obsidian/**',
], { eager: true });
export const archivedChapters = Object.entries(snapshots).map(([file, markdown]) => {
  const [version, subject, name] = file.slice('../../editions/'.length, -3).split('/');
  const entry = history.find(item => item.version === version);
  if (!entry || markdown.frontmatter.draft || !markdown.frontmatter.title) {
    throw new Error(`Invalid archived chapter: ${file}`);
  }
  const slug = name === 'index' ? subject : `${subject}/${name}`;
  const original = `/${slug}${name === 'index' ? '/' : ''}`;
  return { entry, slug, original, href: `/editions/${version}${original}`, markdown };
});

export function editionLink(version: string, path: string) {
  return archivedChapters.find(c => c.entry.version === version && c.original === path)?.href ?? path;
}
