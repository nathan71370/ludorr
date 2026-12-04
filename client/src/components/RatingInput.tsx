import { msgs, tr } from '../i18n.ts';
import { formatRating } from '../labels.ts';

/**
 * Note de 0 à 10 par demi-points : dix crans, chacun cliquable sur sa moitié gauche ou droite.
 * Au clavier : flèches pour ± 0,5, Suppr pour retirer la note.
 */
const M = msgs(
  { label: 'Note sur 10', none: 'Pas de note', outOf: (r: string) => `${r} sur 10`, clear: 'Retirer la note' },
  { label: 'Score out of 10', none: 'No score', outOf: (r) => `${r} out of 10`, clear: 'Clear the score' },
);

export function RatingInput({ value, onChange, readOnly }: { value: number | null; onChange?: (v: number | null) => void; readOnly?: boolean }) {
  const t = tr(M);
  const set = (v: number | null) => { if (!readOnly) onChange?.(v); };
  const onKey = (e: React.KeyboardEvent) => {
    const cur = value ?? 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); set(Math.min(10, cur + 0.5)); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); set(Math.max(0, cur - 0.5)); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); set(null); }
  };
  return (
    <div className="rating">
      <div
        className="rating-track"
        role="slider"
        tabIndex={readOnly ? -1 : 0}
        aria-label={t.label}
        aria-valuemin={0}
        aria-valuemax={10}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value === null ? t.none : t.outOf(formatRating(value))}
        aria-readonly={readOnly}
        onKeyDown={onKey}
      >
        {Array.from({ length: 10 }, (_, i) => {
          const fill = value === null ? 0 : Math.max(0, Math.min(1, value - i));
          return (
            <span key={i} className="rating-step" data-fill={fill === 1 ? 'full' : fill === 0.5 ? 'half' : 'none'}>
              {!readOnly && (
                <>
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => set(i + 0.5)} />
                  <button type="button" tabIndex={-1} aria-hidden="true" onClick={() => set(i + 1)} />
                </>
              )}
            </span>
          );
        })}
      </div>
      <output className="rating-value">{value === null ? '–' : formatRating(value)}<small>/10</small></output>
      {!readOnly && value !== null && <button type="button" className="link" onClick={() => set(null)}>{t.clear}</button>}
    </div>
  );
}
