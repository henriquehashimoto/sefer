import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ApiError, saveCanvas } from '../api.ts';
import type { ConflictState } from '../components/ConflictModal.tsx';
import type { SaveStatus } from '../saveStatus.ts';
import { type CanvasDoc, type FlowEdge, type FlowNode, fromFlow } from './jsonCanvas.ts';

const SAVE_DELAY_MS = 600;

export function useCanvasAutosave({
  path,
  initialDoc,
  initialHash,
  initialContent,
  nodes,
  edges,
}: {
  path: string;
  initialDoc: CanvasDoc;
  initialHash: string;
  initialContent: string;
  nodes: FlowNode[];
  edges: FlowEdge[];
}) {
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [status, setStatus] = useState<SaveStatus>('saved');

  const docRef = useRef(initialDoc);
  const baseHashRef = useRef(initialHash);
  // Último conteúdo gravado (ou carregado): evita salvar por seleção/zoom.
  const savedRef = useRef(initialContent);
  const conflictRef = useRef(false);
  const pendingRef = useRef<string | null>(null);

  const write = useCallback(
    async (content: string) => {
      if (conflictRef.current) return;
      pendingRef.current = null;
      setStatus('saving');
      try {
        const res = await saveCanvas(path, content, baseHashRef.current);
        baseHashRef.current = res.hash;
        savedRef.current = content;
        // Se editou durante o PUT, ainda há o que gravar.
        setStatus(pendingRef.current ? 'dirty' : 'saved');
      } catch (err) {
        if (err instanceof ApiError && err.status === 409) {
          conflictRef.current = true;
          setStatus('conflict');
          setConflict({
            path,
            localContent: content,
            diskContent: String(err.body.currentContent ?? ''),
            diskHash: String(err.body.currentHash ?? ''),
          });
        } else {
          setStatus('error');
        }
      }
    },
    [path],
  );

  // Fila: um PUT por vez, cada um com o hash devolvido pelo anterior (senão vira falso conflito).
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const save = useCallback(
    (content: string) => {
      queueRef.current = queueRef.current.then(() => write(content));
      return queueRef.current;
    },
    [write],
  );

  // Depender do texto (e não de nodes/edges) faz selecionar e dar zoom não rearmar o autosave
  // nem apagar um "Erro ao salvar".
  const content = useMemo(() => fromFlow(docRef.current, nodes, edges), [nodes, edges]);
  useEffect(() => {
    if (content === savedRef.current) {
      // Voltou ao que está gravado (ex.: desfez antes do debounce, ou depois de um erro).
      pendingRef.current = null;
      setStatus((s) => (s === 'dirty' || s === 'error' ? 'saved' : s));
      return;
    }
    pendingRef.current = content;
    setStatus((s) => (s === 'conflict' || s === 'saving' ? s : 'dirty'));
    const timer = setTimeout(() => void save(content), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [content, save]);

  // Ao sair do canvas, grava na hora o que ainda estava no debounce.
  useEffect(
    () => () => {
      if (pendingRef.current) void save(pendingRef.current);
    },
    [save],
  );

  // Sair da página com algo não gravado pede confirmação.
  useEffect(() => {
    if (status === 'saved') return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [status]);

  const serialize = useCallback(
    (ns: FlowNode[], es: FlowEdge[]) => fromFlow(docRef.current, ns, es),
    [],
  );

  const retry = useCallback(() => {
    void save(content);
  }, [content, save]);

  const keepLocal = useCallback(() => {
    if (!conflict) return;
    baseHashRef.current = conflict.diskHash;
    conflictRef.current = false;
    setConflict(null);
    void save(conflict.localContent);
  }, [conflict, save]);

  const resetToDisk = useCallback((doc: CanvasDoc, hash: string, serialized: string) => {
    docRef.current = doc;
    baseHashRef.current = hash;
    savedRef.current = serialized;
    pendingRef.current = null;
    conflictRef.current = false;
    setConflict(null);
    setStatus('saved');
  }, []);

  return { status, conflict, serialize, retry, keepLocal, resetToDisk };
}
