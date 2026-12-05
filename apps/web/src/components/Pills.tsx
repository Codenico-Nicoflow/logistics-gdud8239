/** One of a few exclusive choices as a row of pills; a radiogroup so a screen reader hears it as one question. */
export function Pills<V extends string>({ label, value, options, onChange, disabled }: { label: string; value: V; options: { value: V; label: string }[]; onChange: (v: V) => void; disabled?: boolean }) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex flex-wrap items-center gap-1.5 ${disabled ? 'opacity-50' : ''}`}>
      <span className="text-meta font-semibold text-graphite">{label}</span>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          disabled={disabled}
          onClick={() => onChange(o.value)}
          className={`min-h-9 rounded-full border px-3 text-meta font-semibold transition-[background-color,color,border-color,transform] duration-150 active:scale-95 motion-reduce:transition-none ${
            o.value === value ? 'border-field bg-field text-white' : 'border-rule-strong bg-card-raised text-ink-soft hover:bg-card'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
