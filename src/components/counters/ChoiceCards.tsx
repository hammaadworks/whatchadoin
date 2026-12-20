/** A small set of choice cards (a radiogroup): bold name and a plain hint. Stacked = one per line. */
export default function ChoiceCards<T extends string>({label, value, options, onChange, stacked, hideLabel}: {
    label: string; value: T; options: [T, string, string][]; onChange: (v: T) => void; stacked?: boolean; hideLabel?: boolean;
}) {
    return (
        <div>
            {!hideLabel && <span className="form-label form-label--tight form-label--bold">{label}</span>}
            <div role="radiogroup" aria-label={label} className={`choice-cards${stacked ? ' is-stacked' : ''}`}>
                {options.map(([val, name, hint]) => (
                    <button key={val} type="button" role="radio" aria-checked={value === val}
                            className={`choice-card ${value === val ? 'primary' : 'secondary'}`}
                            onClick={() => onChange(val)}>
                        <strong>{name}</strong>
                        <span className="choice-card-hint">{hint}</span>
                    </button>
                ))}
            </div>
        </div>
    );
}
