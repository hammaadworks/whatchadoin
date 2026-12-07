import {Globe} from 'lucide-react';

/**
 * The one Private ⇄ Public switch (Public Mode shows only items with it on). Used by every form that has the flag:
 * habits, goals, milestones, coins, memos, folders. `what` names the item for screen readers.
 */
export function PublicSwitch({checked, onChange, what, compact = false}: {
    checked: boolean;
    onChange: (isPublic: boolean) => void;
    what: string;
    compact?: boolean;
}) {
    const side = (on: boolean) => ({
        color: on ? (checked ? 'var(--success)' : 'var(--text-strong)') : 'var(--text-secondary)',
        fontWeight: on ? 600 : 400,
        opacity: on ? 1 : 0.6,
    });
    return (
        <label className="public-switch" style={{display: 'flex', alignItems: 'center', gap: '8px', marginTop: compact ? 0 : '16px', cursor: 'pointer', fontSize: compact ? '12px' : '13px'}}>
            {!compact && <span style={side(!checked)}>Private</span>}
            <span className="ios-switch">
                <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)}
                       aria-label={`Public: show this ${what} in Public Mode`}/>
                <span className="ios-slider"></span>
            </span>
            <span style={{...side(checked), display: 'flex', alignItems: 'center', gap: '4px'}}>
                <Globe size={13} aria-hidden="true"/> {compact ? 'Public' : 'Public (Visible to others)'}
            </span>
        </label>
    );
}
