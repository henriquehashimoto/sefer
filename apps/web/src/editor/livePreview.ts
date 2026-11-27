import type { Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { findCodeRanges, isInsideRanges, parseFrontmatter } from '@sefer/markdown';

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|avif)$/i;
const WIKILINK_RE = /(!)?\[\[([^[\]\r\n]+)\]\]/g;
const TAG_RE = /(^|[^\p{L}\p{N}_/:-])(#[\p{L}\p{N}_/-]+)/gu;
const HAS_LETTER_RE = /\p{L}/u;
const INLINE_CODE_RE = /`([^`\n]+)`/g;
const BOLD_RE = /\*\*([^*\n]+)\*\*/g;
const STRIKE_RE = /~~([^~\n]+)~~/g;
const ITALIC_RE = /(?<!\*)\*(?!\*)([^*\n]+)(?<!\*)\*(?!\*)/g;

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

function activeLinesSet(view: EditorView): Set<number> {
  const active = new Set<number>();
  for (const sel of view.state.selection.ranges) {
    const startLine = view.state.doc.lineAt(sel.from).number;
    const endLine = view.state.doc.lineAt(sel.to).number;
    for (let n = startLine; n <= endLine; n++) active.add(n);
  }
  return active;
}

function buildDecorations(view: EditorView, livePreview: boolean): DecorationSet {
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

    // Callouts e citações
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

    // Títulos H1–H3
    const headingMatch = /^(#{1,3})\s+/.exec(lineText);
    if (headingMatch?.[1]) {
      const level = headingMatch[1].length;
      ranges.push(Decoration.line({ class: `cm-sefer-h${level}` }).range(line.from));
      if (livePreview && !isActive) {
        ranges.push(Decoration.replace({}).range(line.from, line.from + headingMatch[0].length));
      }
    }

    // Inline code
    INLINE_CODE_RE.lastIndex = 0;
    let codeMatch = INLINE_CODE_RE.exec(lineText);
    while (codeMatch !== null) {
      const from = line.from + codeMatch.index;
      const to = from + codeMatch[0].length;
      if (livePreview && !isActive) {
        ranges.push(Decoration.replace({}).range(from, from + 1));
        ranges.push(Decoration.mark({ class: 'cm-sefer-code' }).range(from + 1, to - 1));
        ranges.push(Decoration.replace({}).range(to - 1, to));
      } else {
        ranges.push(Decoration.mark({ class: 'cm-sefer-code' }).range(from, to));
      }
      codeMatch = INLINE_CODE_RE.exec(lineText);
    }

    // Negrito **...**
    BOLD_RE.lastIndex = 0;
    let boldMatch = BOLD_RE.exec(lineText);
    while (boldMatch !== null) {
      const from = line.from + boldMatch.index;
      const to = from + boldMatch[0].length;
      if (!isInsideRanges(from, codeRanges)) {
        if (livePreview && !isActive) {
          ranges.push(Decoration.replace({}).range(from, from + 2));
          ranges.push(Decoration.mark({ class: 'cm-sefer-bold' }).range(from + 2, to - 2));
          ranges.push(Decoration.replace({}).range(to - 2, to));
        } else {
          ranges.push(Decoration.mark({ class: 'cm-sefer-bold' }).range(from, to));
        }
      }
      boldMatch = BOLD_RE.exec(lineText);
    }

    // Riscado ~~...~~
    STRIKE_RE.lastIndex = 0;
    let strikeMatch = STRIKE_RE.exec(lineText);
    while (strikeMatch !== null) {
      const from = line.from + strikeMatch.index;
      const to = from + strikeMatch[0].length;
      if (!isInsideRanges(from, codeRanges)) {
        if (livePreview && !isActive) {
          ranges.push(Decoration.replace({}).range(from, from + 2));
          ranges.push(Decoration.mark({ class: 'cm-sefer-strike' }).range(from + 2, to - 2));
          ranges.push(Decoration.replace({}).range(to - 2, to));
        } else {
          ranges.push(Decoration.mark({ class: 'cm-sefer-strike' }).range(from, to));
        }
      }
      strikeMatch = STRIKE_RE.exec(lineText);
    }

    // Itálico *...*
    ITALIC_RE.lastIndex = 0;
    let italicMatch = ITALIC_RE.exec(lineText);
    while (italicMatch !== null) {
      const from = line.from + italicMatch.index;
      const to = from + italicMatch[0].length;
      if (!isInsideRanges(from, codeRanges)) {
        if (livePreview && !isActive) {
          ranges.push(Decoration.replace({}).range(from, from + 1));
          ranges.push(Decoration.mark({ class: 'cm-sefer-italic' }).range(from + 1, to - 1));
          ranges.push(Decoration.replace({}).range(to - 1, to));
        } else {
          ranges.push(Decoration.mark({ class: 'cm-sefer-italic' }).range(from, to));
        }
      }
      italicMatch = ITALIC_RE.exec(lineText);
    }

    // Wikilinks e embeds
    WIKILINK_RE.lastIndex = 0;
    let wlMatch = WIKILINK_RE.exec(lineText);
    while (wlMatch !== null) {
      const from = line.from + wlMatch.index;
      const to = from + wlMatch[0].length;
      if (!isInsideRanges(from, codeRanges)) {
        const isEmbed = Boolean(wlMatch[1]);
        const inner = (wlMatch[2] ?? '').trim();
        const pipeIdx = inner.indexOf('|');
        const targetPart = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
        const alias = pipeIdx >= 0 ? inner.slice(pipeIdx + 1).trim() : '';
        const hashIdx = targetPart.indexOf('#');
        const target = (hashIdx >= 0 ? targetPart.slice(0, hashIdx) : targetPart).trim();
        const label = alias || targetPart;

        if (livePreview && !isActive && isEmbed && IMAGE_EXT_RE.test(target)) {
          const filename = target.split('/').pop() ?? target;
          ranges.push(
            Decoration.replace({ widget: new ImageEmbedWidget(filename) }).range(from, to),
          );
        } else if (livePreview && !isActive && target) {
          ranges.push(
            Decoration.replace({ widget: new WikiLinkWidget(label, target) }).range(from, to),
          );
        } else if (target) {
          ranges.push(
            Decoration.mark({
              class: 'cm-sefer-wikilink',
              attributes: { 'data-wikilink-target': target },
            }).range(from, to),
          );
        }
      }
      wlMatch = WIKILINK_RE.exec(lineText);
    }

    // Tags #tag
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

  return Decoration.set(ranges, true);
}

export function createMarkdownPreviewExtension(livePreview: boolean) {
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(view: EditorView) {
        this.decorations = buildDecorations(view, livePreview);
      }
      update(update: ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged) {
          this.decorations = buildDecorations(update.view, livePreview);
        }
      }
    },
    { decorations: (v) => v.decorations },
  );
}
