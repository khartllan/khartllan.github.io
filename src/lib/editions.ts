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
export const editions = [current, ...history.sort((a, b) => b.released.localeCompare(a.released))];
if (new Set(editions.map((entry) => entry.version)).size !== editions.length) {
  throw new Error('Duplicate public edition');
}
