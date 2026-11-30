export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'conflict' | 'error';

export const STATUS_LABEL: Record<SaveStatus, string> = {
  saved: 'Salvo',
  dirty: 'Não salvo',
  saving: 'Salvando…',
  conflict: 'Conflito',
  error: 'Erro ao salvar',
};
