import { CANVAS_COLORS } from './jsonCanvas.ts';

// `value` é a cor atual ("1" a 6); `undefined` limpa a cor.
export function ColorPicker({
  value,
  onChange,
}: {
  value: unknown;
  onChange: (color: string | undefined) => void;
}) {
  return (
    <>
      {Object.entries(CANVAS_COLORS).map(([key, hex]) => (
        <button
          key={key}
          type="button"
          aria-label={`Cor ${key}`}
          aria-pressed={value === key}
          onClick={() => onChange(key)}
          style={{ background: hex }}
          className="h-4 w-4 rounded-full border border-line aria-pressed:ring-2 aria-pressed:ring-accent"
        />
      ))}
      <button
        type="button"
        onClick={() => onChange(undefined)}
        className="text-xs text-muted hover:text-fg"
      >
        Sem cor
      </button>
    </>
  );
}
