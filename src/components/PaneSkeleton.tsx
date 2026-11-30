/** Calm loading placeholder: grey rows, no spinner. Motion is switched off by reduced-motion. */
export default function PaneSkeleton({rows = 4}: { rows?: number }) {
    return (
        <div className="skeleton-pane" role="status" aria-label="Loading">
            {Array.from({length: rows}, (_, i) => (
                <div key={i} className="skeleton-row">
                    <span className="skeleton-dot"/>
                    <span className="skeleton-lines">
                        <span className="skeleton-bar" style={{width: `${72 - i * 9}%`}}/>
                        <span className="skeleton-bar skeleton-bar-sm" style={{width: `${40 + (i % 2) * 14}%`}}/>
                    </span>
                </div>
            ))}
        </div>
    );
}
