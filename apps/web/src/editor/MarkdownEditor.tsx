import { markdown } from '@codemirror/lang-markdown';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, placeholder } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useEffect, useRef } from 'react';
import { type NoteSummary, type TagCount, uploadAttachment } from '../api.ts';
import { createSeferCompletions } from './completions.ts';
import { createMarkdownPreviewExtension } from './livePreview.ts';

type MarkdownEditorProps = {
  noteKey: string;
  initialContent: string;
  livePreview: boolean;
  notes: NoteSummary[];
  tags: TagCount[];
  onChange: (content: string) => void;
  onOpenWikiLink: (target: string) => void;
  onUploadError?: (message: string) => void;
};

export function MarkdownEditor({
  noteKey,
  initialContent,
  livePreview,
  notes,
  tags,
  onChange,
  onOpenWikiLink,
  onUploadError,
}: MarkdownEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const previewCompartment = useRef(new Compartment());

  const notesRef = useRef(notes);
  notesRef.current = notes;
  const tagsRef = useRef(tags);
  tagsRef.current = tags;
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onOpenLinkRef = useRef(onOpenWikiLink);
  onOpenLinkRef.current = onOpenWikiLink;
  const onUploadErrorRef = useRef(onUploadError);
  onUploadErrorRef.current = onUploadError;
  const livePreviewRef = useRef(livePreview);
  livePreviewRef.current = livePreview;
  const initialContentRef = useRef(initialContent);
  initialContentRef.current = initialContent;

  // biome-ignore lint/correctness/useExhaustiveDependencies: recria o editor apenas quando noteKey muda
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const handleDomEvents = EditorView.domEventHandlers({
      mousedown(event) {
        const el = event.target instanceof HTMLElement ? event.target : null;
        const linkEl = el?.closest<HTMLElement>('[data-wikilink-target]');
        if (!linkEl) return false;
        const target = linkEl.dataset.wikilinkTarget;
        if (!target) return false;
        const isWidget = linkEl.dataset.wikilinkWidget === 'true';
        // Clique simples navega apenas em widgets renderizados (fora da linha ativa).
        // Na sintaxe bruta [[...]] (linha ativa ou modo fonte), clique simples edita e Cmd/Ctrl+Click navega.
        if (isWidget || event.metaKey || event.ctrlKey) {
          event.preventDefault();
          onOpenLinkRef.current(target);
          return true;
        }
        return false;
      },
      paste(event, view) {
        const items = event.clipboardData?.items;
        if (!items) return false;
        for (const item of items) {
          if (item.kind === 'file' && item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (!file) continue;
            event.preventDefault();
            const ext = file.type.split('/')[1] || 'png';
            const named =
              file.name && file.name !== 'image.png'
                ? file
                : new File([file], `imagem-${Date.now()}.${ext}`, { type: file.type });
            void uploadAttachment(named)
              .then(({ filename }) => {
                const insert = `![[${filename}]]`;
                const pos = view.state.selection.main.head;
                view.dispatch({
                  changes: { from: pos, to: pos, insert },
                  selection: { anchor: pos + insert.length },
                });
              })
              .catch(() => {
                onUploadErrorRef.current?.('Não foi possível enviar a imagem colada.');
              });
            return true;
          }
        }
        return false;
      },
    });

    const state = EditorState.create({
      doc: initialContentRef.current,
      extensions: [
        basicSetup,
        markdown(),
        EditorView.lineWrapping,
        placeholder('Comece a escrever… Use [[nota]] para criar links e #tags.'),
        previewCompartment.current.of(createMarkdownPreviewExtension(livePreviewRef.current)),
        createSeferCompletions(
          () => notesRef.current,
          () => tagsRef.current,
        ),
        handleDomEvents,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: host });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [noteKey]);

  // Alterna live preview sem recriar o editor nem perder o histórico de undo
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: previewCompartment.current.reconfigure(createMarkdownPreviewExtension(livePreview)),
    });
  }, [livePreview]);

  return <div ref={hostRef} className="sefer-editor h-full w-full" data-testid="markdown-editor" />;
}
