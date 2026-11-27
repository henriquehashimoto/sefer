import type { Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import {
  extractLinks,
  findCodeRanges,
  isInsideRanges,
  parseFrontmatter,
  type Range as TextRange,
} from '@sefer/markdown';

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif)$/i;
const TAG_RE = /(^|[^\p{L}\p{N}_/:-])(#[\p{L}\p{N}_/-]+)/gu;
const HAS_LETTER_RE = /\p{L}/u;

const INLINE_STYLES: readonly { re: RegExp; delim: number; cls: string; ignoreCode: boolean }[] = [
  { re: /`([^`\n]+)`/g, delim: 1, cls: 'cm-sefer-code', ignoreCode: false },
  { re: /\*\*([^*\n]+)\*\*/g, delim: 2, cls: 'cm-sefer-bold', ignoreCode: true },
  { re: /~~([^~\n]+)~~/g, delim: 2, cls: 'cm-sefer-strike', ignoreCode: true },
  {
    re: /(?<!\*)\*(?!\*)([^*\n]+)(?<!\*)\*(?!\*)/g,
    delim: 1,
    cls: 'cm-sefer-italic',
    ignoreCode: true,
  },
];

class WikiLinkWidget extends WidgetType {
  readonly label: string;
  readonly target: string;

  constructor(label: string, target: string) {
    super();
    this.label = label;
    this.target = target;
  }

  override eq(other: WikiLinkWidget) {
    return other.label === this.label && other.target === this.target;
  }

  override toDOM() {
    const span = document.createElement('span');
    span.className = 'cm-sefer-wikilink';
    span.textContent = this.label;
    span.dataset.wikilinkTarget = this.target;
    span.dataset.wikilinkWidget = 'true';
    return span;
  }

  override ignoreEvent() {
    return false;
  }
}

class ImageEmbedWidget extends WidgetType {
  readonly filename: string;

  constructor(filename: string) {
    super();
    this.filename = filename;
  }

  override eq(other: ImageEmbedWidget) {
    return other.filename === this.filename;
  }

  override toDOM() {
    const img = document.createElement('img');
    img.className = 'cm-sefer-embed-img';
    img.src = `/api/attachments/${encodeURIComponent(this.filename)}`;
    img.alt = this.filename;
    img.loading = 'lazy';
    return img;
  }
}

class NoteEmbedWidget extends WidgetType {
  readonly label: string;
  readonly target: string;

  constructor(label: string, target: string) {
    super();
    this.label = label;
    this.target = target;
  }

  override eq(other: NoteEmbedWidget) {
    return other.label === this.label && other.target === this.target;
  }

  override toDOM() {
    const box = document.createElement('span');
    box.className = 'cm-sefer-note-embed';
    box.dataset.wikilinkTarget = this.target;
    box.dataset.wikilinkWidget = 'true';

    const badge = document.createElement('span');
    badge.className = 'cm-sefer-note-embed-badge';
    badge.textContent = 'Nota';

    const title = document.createElement('span');
    title.textContent = this.label;

    box.append(badge, title);
    return box;
  }

  override ignoreEvent() {
    return false;
  }
}

function activeLinesSet(view: EditorView): Set<number> {
  const active = new Set<number>();
  for (const sel of view.state.selection.ranges) {
    const startLine = view.state.doc.lineAt(sel.from).number;
    const endLine = view.state.doc.lineAt(sel.to).number;
    for (let n = startLine; n <= endLine; n++) active.add(n);
  }
  return active;
}

function applyInlineStyle(
  lineFrom: number,
  lineText: string,
  spec: (typeof INLINE_STYLES)[number],
  hideDelimiters: boolean,
  codeRanges: readonly TextRange[],
  out: Range<Decoration>[],
) {
  spec.re.lastIndex = 0;
  let match = spec.re.exec(lineText);
  while (match !== null) {
    const from = lineFrom + match.index;
    const to = from + match[0].length;
    if (!spec.ignoreCode || !isInsideRanges(from, codeRanges)) {
      if (hideDelimiters) {
        out.push(Decoration.replace({}).range(from, from + spec.delim));
        out.push(Decoration.mark({ class: spec.cls }).range(from + spec.delim, to - spec.delim));
        out.push(Decoration.replace({}).range(to - spec.delim, to));
      } else {
        out.push(Decoration.mark({ class: spec.cls }).range(from, to));
      }
    }
    match = spec.re.exec(lineText);
  }
}

export function buildMarkdownDecorations(view: EditorView, livePreview: boolean): DecorationSet {
  const doc = view.state.doc;
  const text = doc.toString();
  const ranges: Range<Decoration>[] = [];
  const activeLines = activeLinesSet(view);
  const codeRanges = findCodeRanges(text);
  const fm = parseFrontmatter(text);
  const fmEndLine = fm.bodyOffset > 0 ? doc.lineAt(Math.max(0, fm.bodyOffset - 1)).number : 0;

  let inCallout = false;

  for (let lineNum = 1; lineNum <= doc.lines; lineNum++) {
    const line = doc.line(lineNum);
    const isActive = activeLines.has(lineNum);
    const lineText = line.text;

    if (lineNum <= fmEndLine) {
      ranges.push(Decoration.line({ class: 'cm-sefer-frontmatter' }).range(line.from));
      continue;
    }

    if (isInsideRanges(line.from, codeRanges)) {
      inCallout = false;
      continue;
    }

    const calloutMatch = /^>\s*\[!([a-zA-Z0-9_-]+)\]\s*(.*)$/.exec(lineText);
    if (calloutMatch) {
      inCallout = true;
      ranges.push(Decoration.line({ class: 'cm-sefer-callout' }).range(line.from));
      ranges.push(Decoration.mark({ class: 'cm-sefer-callout-title' }).range(line.from, line.to));
    } else if (/^>\s?/.test(lineText)) {
      ranges.push(
        Decoration.line({ class: inCallout ? 'cm-sefer-callout' : 'cm-sefer-quote' }).range(
          line.from,
        ),
      );
    } else {
      inCallout = false;
    }

    const headingMatch = /^(#{1,6})\s+/.exec(lineText);
    if (headingMatch?.[1]) {
      const level = headingMatch[1].length;
      ranges.push(Decoration.line({ class: `cm-sefer-h${level}` }).range(line.from));
      if (livePreview && !isActive) {
        ranges.push(Decoration.replace({}).range(line.from, line.from + headingMatch[0].length));
      }
    }

    const hideDelimiters = livePreview && !isActive;
    for (const spec of INLINE_STYLES) {
      applyInlineStyle(line.from, lineText, spec, hideDelimiters, codeRanges, ranges);
    }

    TAG_RE.lastIndex = 0;
    let tagMatch = TAG_RE.exec(lineText);
    while (tagMatch !== null) {
      const prefix = tagMatch[1] ?? '';
      const fullTag = tagMatch[2] ?? '';
      const from = line.from + tagMatch.index + prefix.length;
      const to = from + fullTag.length;
      if (HAS_LETTER_RE.test(fullTag) && !isInsideRanges(from, codeRanges)) {
        ranges.push(Decoration.mark({ class: 'cm-sefer-tag' }).range(from, to));
      }
      tagMatch = TAG_RE.exec(lineText);
    }
  }

  // Reaproveita o parser compartilhado @sefer/markdown para wikilinks e embeds
  for (const link of extractLinks(text)) {
    const isActive = activeLines.has(link.line);
    const label = link.alias ?? (link.heading ? `${link.target}#${link.heading}` : link.target);

    if (livePreview && !isActive && link.isEmbed && IMAGE_EXT_RE.test(link.target)) {
      const filename = link.target.split('/').pop() ?? link.target;
      ranges.push(
        Decoration.replace({ widget: new ImageEmbedWidget(filename) }).range(link.from, link.to),
      );
    } else if (livePreview && !isActive && link.isEmbed) {
      ranges.push(
        Decoration.replace({ widget: new NoteEmbedWidget(label, link.target) }).range(
          link.from,
          link.to,
        ),
      );
    } else if (livePreview && !isActive) {
      ranges.push(
        Decoration.replace({ widget: new WikiLinkWidget(label, link.target) }).range(
          link.from,
          link.to,
        ),
      );
    } else {
      ranges.push(
        Decoration.mark({
          class: 'cm-sefer-wikilink',
          attributes: { 'data-wikilink-target': link.target },
        }).range(link.from, link.to),
      );
    }
  }

  return Decoration.set(ranges, true);
}

export function createMarkdownPreviewExtension(livePreview: boolean) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildMarkdownDecorations(view, livePreview);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildMarkdownDecorations(update.view, livePreview);
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
}
