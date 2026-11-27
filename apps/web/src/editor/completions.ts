import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { baseNameNoExt } from '@sefer/markdown';
import type { NoteSummary, TagCount } from '../api.ts';

export function createWikiLinkSource(getNotes: () => NoteSummary[]) {
  return function wikiLinkSource(context: CompletionContext): CompletionResult | null {
    const match = context.matchBefore(/\[\[[^[\]\r\n]*/);
    if (!match) return null;
    const query = match.text.slice(2).toLowerCase();
    const hasClosing = context.state.sliceDoc(context.pos, context.pos + 2) === ']]';

    const options: Completion[] = [];
    for (const note of getNotes()) {
      const shortName = baseNameNoExt(note.path);
      const searchable = [shortName, note.title, note.path, ...note.aliases]
        .join(' ')
        .toLowerCase();
      if (query && !searchable.includes(query)) continue;
      options.push({
        label: shortName,
        detail: note.path.includes('/') ? note.path : undefined,
        apply: hasClosing ? shortName : `${shortName}]]`,
        type: 'text',
      });
    }

    return {
      from: match.from + 2,
      options,
      filter: false,
    };
  };
}

export function createTagSource(getTags: () => TagCount[]) {
  return function tagSource(context: CompletionContext): CompletionResult | null {
    const match = context.matchBefore(/(?:^|\s)#[\p{L}\p{N}_/-]*/u);
    if (!match) return null;
    const hashOffset = match.text.indexOf('#');
    const query = match.text.slice(hashOffset + 1).toLowerCase();
    const options: Completion[] = getTags()
      .filter((t) => !query || t.tag.toLowerCase().includes(query))
      .map((t) => ({
        label: `#${t.tag}`,
        detail: String(t.count),
        apply: t.tag,
        type: 'keyword',
      }));
    if (options.length === 0) return null;

    return {
      from: match.from + hashOffset + 1,
      options,
      filter: false,
    };
  };
}

export function createSeferCompletions(getNotes: () => NoteSummary[], getTags: () => TagCount[]) {
  return autocompletion({
    override: [createWikiLinkSource(getNotes), createTagSource(getTags)],
    activateOnTyping: true,
  });
}
