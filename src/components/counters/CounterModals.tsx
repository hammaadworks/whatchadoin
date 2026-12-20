import type React from 'react';
import BaseModal from '../BaseModal';
import {formatDay} from '../../utils/localDate';
import type {BacklogEdit, ReasonEntry, TargetChange} from './counterPaneTypes';

type Setter<T> = React.Dispatch<React.SetStateAction<T | null>>;

/** Modal 2: Target Scope Change Prompt. */
export function TargetChangeModal({targetChangeModal, setTargetChangeModal, selectedDate, onConfirm}: {
    targetChangeModal: TargetChange | null; setTargetChangeModal: Setter<TargetChange>; selectedDate: string; onConfirm: () => void;
}) {
    return (
        <BaseModal
            isOpen={!!targetChangeModal}
            onClose={() => setTargetChangeModal(null)}
            maxWidth="440px"
            bodyClassName="modal-body-fixed-footer"
            title={targetChangeModal ? `Change Target for "${targetChangeModal.counter.name}"` : ''}
        >
            {targetChangeModal && (
                <div className="modal-form-layout">
                    <div className="modal-form-content">
                        {/* 1. Show Previous Target */}
                        <div style={{
                            background: 'color-mix(in srgb, var(--ink) 4%, transparent)',
                            borderRadius: '10px',
                            padding: '12px 14px',
                            border: '1px solid var(--panel-border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center'
                        }}>
                            <div>
                                <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-secondary)', fontWeight: '700', letterSpacing: '0.5px' }}>
                                    Previous Target
                                </span>
                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                    {targetChangeModal.counter.cadence === 'total' ? 'Current Goal' : `Active for ${formatDay(selectedDate)}`}
                                </div>
                            </div>
                            <div style={{ fontSize: '18px', fontWeight: '800', color: 'var(--text-strong)' }}>
                                {targetChangeModal.prevTarget} <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-secondary)' }}>{targetChangeModal.counter.unit || 'reps'}</span>
                            </div>
                        </div>

                        {/* 2. Accept New Target */}
                        <div>
                            <label className="form-label form-label--bold">
                                New Target ({targetChangeModal.counter.unit || 'reps'}) *
                            </label>
                            <input
                                type="number"
                                min="0.0001"
                                step="any"
                                value={targetChangeModal.newTarget}
                                onChange={e => setTargetChangeModal(prev => prev ? { ...prev, newTarget: Number(e.target.value) || 0 } : null)}
                                autoFocus
                                style={{
                                    width: '100%',
                                    padding: '10px 14px',
                                    borderRadius: '8px',
                                    fontSize: '18px',
                                    fontWeight: '800',
                                    background: 'color-mix(in srgb, var(--ink) 12%, transparent)',
                                    border: '1px solid var(--panel-border)',
                                    color: 'var(--accent)'
                                }}
                            />
                        </div>

                        {/* 3. Ask whether to set from today or change for all (Only for date-bound counters) */}
                        {targetChangeModal.counter.cadence === 'total' ? (
                            <div style={{
                                background: 'rgba(0, 245, 212, 0.08)',
                                border: '1px solid rgba(0, 245, 212, 0.25)',
                                borderRadius: '10px',
                                padding: '12px',
                                fontSize: '12px',
                                color: 'var(--text-secondary)',
                                lineHeight: 1.4
                            }}>
                                <strong style={{ color: 'var(--text-strong)', display: 'block', marginBottom: '2px' }}>Plain Counter (No date bound)</strong>
                                This counter has no carry-over or historical dates. Applying will directly update the target to {targetChangeModal.newTarget} {targetChangeModal.counter.unit || 'reps'}.
                            </div>
                        ) : (
                            <div>
                                <label className="form-label form-label--loose form-label--bold">
                                    Target Application Scope
                                </label>
                                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                                    {/* Option 1: DEFAULT - Set from today */}
                                    <label style={{
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: '10px',
                                        padding: '12px',
                                        borderRadius: '10px',
                                        background: targetChangeModal.scope === 'from_today' ? 'rgba(0, 245, 212, 0.1)' : 'color-mix(in srgb, var(--ink) 3%, transparent)',
                                        border: `1px solid ${targetChangeModal.scope === 'from_today' ? 'var(--accent)' : 'var(--panel-border)'}`,
                                        cursor: 'pointer'
                                    }}>
                                        <input
                                            type="radio"
                                            name="targetScope"
                                            checked={targetChangeModal.scope === 'from_today'}
                                            onChange={() => setTargetChangeModal(prev => prev ? { ...prev, scope: 'from_today' } : null)}
                                            style={{ marginTop: '3px' }}
                                        />
                                        <div>
                                            <div style={{ fontWeight: '700', fontSize: '13px', color: 'var(--text-strong)' }}>
                                                Set this target from today (Default) ⭐
                                            </div>
                                            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', lineHeight: 1.4 }}>
                                                Preserves previous target ({targetChangeModal.prevTarget}) for historical dates; applies {targetChangeModal.newTarget} from {formatDay(selectedDate)} onwards.
                                            </div>
                                        </div>
                                    </label>

                                    {/* Option 2: Change for all */}
                                    <label style={{
                                        display: 'flex',
                                        alignItems: 'flex-start',
                                        gap: '10px',
                                        padding: '12px',
                                        borderRadius: '10px',
                                        background: targetChangeModal.scope === 'all' ? 'rgba(0, 245, 212, 0.1)' : 'color-mix(in srgb, var(--ink) 3%, transparent)',
                                        border: `1px solid ${targetChangeModal.scope === 'all' ? 'var(--accent)' : 'var(--panel-border)'}`,
                                        cursor: 'pointer'
                                    }}>
                                        <input
                                            type="radio"
                                            name="targetScope"
                                            checked={targetChangeModal.scope === 'all'}
                                            onChange={() => setTargetChangeModal(prev => prev ? { ...prev, scope: 'all' } : null)}
                                            style={{ marginTop: '3px' }}
                                        />
                                        <div>
                                            <div style={{ fontWeight: '700', fontSize: '13px', color: 'var(--text-strong)' }}>
                                                Change for all dates
                                            </div>
                                            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px', lineHeight: 1.4 }}>
                                                Retroactively updates target to {targetChangeModal.newTarget} across all past, present, and future dates.
                                            </div>
                                        </div>
                                    </label>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="modal-form-actions" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="secondary" onClick={() => setTargetChangeModal(null)}>
                            Cancel
                        </button>
                        <button
                            type="button"
                            className="primary"
                            onClick={onConfirm}
                            style={{ padding: '8px 20px', borderRadius: '8px', fontWeight: '700' }}
                        >
                            Apply Target
                        </button>
                    </div>
                </div>
            )}
        </BaseModal>
    );
}

/** Modal 3: Direct Backlog Edit Modal. */
export function BacklogEditModal({backlogEditModal, setBacklogEditModal, onSubmit}: {
    backlogEditModal: BacklogEdit | null; setBacklogEditModal: Setter<BacklogEdit>; onSubmit: (e: React.FormEvent) => void;
}) {
    return (
        <BaseModal
            isOpen={!!backlogEditModal}
            onClose={() => setBacklogEditModal(null)}
            maxWidth="440px"
            bodyClassName="modal-body-fixed-footer"
            title={backlogEditModal ? `Edit carried over for "${backlogEditModal.counter.name}"` : ''}
        >
            {backlogEditModal && (
                <form onSubmit={onSubmit} className="modal-form-layout">
                    <div className="modal-form-content">
                        {/* Current Live Backlog Display */}
                        <div style={{
                            background: 'color-mix(in srgb, var(--ink) 4%, transparent)',
                            borderRadius: '10px',
                            padding: '12px 14px',
                            border: '1px solid var(--panel-border)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center'
                        }}>
                            <div>
                                <span style={{ fontSize: '11px', textTransform: 'uppercase', color: 'var(--text-secondary)', fontWeight: '700', letterSpacing: '0.5px' }}>
                                    Carried over now
                                </span>
                                <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '2px' }}>
                                    {backlogEditModal.currentBacklog > 0 ? 'Catching up' : (backlogEditModal.currentBacklog === 0 ? 'On track' : 'Ahead of target')}
                                </div>
                            </div>
                            <div style={{
                                fontSize: '18px',
                                fontWeight: '800',
                                color: backlogEditModal.currentBacklog > 0 ? 'var(--due)' : (backlogEditModal.currentBacklog === 0 ? 'var(--accent)' : '#00F5D4')
                            }}>
                                {backlogEditModal.currentBacklog > 0 ? `+${backlogEditModal.currentBacklog}` : backlogEditModal.currentBacklog} <span style={{ fontSize: '12px', fontWeight: '500', color: 'var(--text-secondary)' }}>{backlogEditModal.counter.unit || 'reps'}</span>
                            </div>
                        </div>

                        <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                                <label style={{ fontSize: '12px', fontWeight: '600', color: 'var(--text-secondary)' }}>
                                    New Backlog ({backlogEditModal.counter.unit || 'reps'}) *
                                </label>
                                <button
                                    type="button"
                                    onClick={() => setBacklogEditModal(prev => prev ? { ...prev, newBacklog: 0 } : null)}
                                    style={{
                                        background: 'transparent',
                                        border: 'none',
                                        color: 'var(--accent)',
                                        fontSize: '11px',
                                        cursor: 'pointer',
                                        padding: 0,
                                        fontWeight: '600',
                                        textDecoration: 'underline'
                                    }}
                                >
                                    Set to 0 (clear carried over)
                                </button>
                            </div>
                            <input
                                type="number"
                                value={backlogEditModal.newBacklog}
                                onChange={e => setBacklogEditModal(prev => prev ? { ...prev, newBacklog: Number(e.target.value) || 0 } : null)}
                                autoFocus
                                style={{
                                    width: '100%',
                                    padding: '10px 14px',
                                    borderRadius: '8px',
                                    fontSize: '18px',
                                    fontWeight: '800',
                                    background: 'color-mix(in srgb, var(--ink) 12%, transparent)',
                                    border: '1px solid var(--panel-border)',
                                    color: 'var(--text-strong)'
                                }}
                            />
                            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '6px', lineHeight: 1.4 }}>
                                Tip: If you completed reps in the past that you forgot to log, decrease this number (e.g. by subtracting the done amount) or set it to 0.
                            </div>
                        </div>

                        {/* Quick delta adjustment pills */}
                        <div>
                            <label style={{ fontSize: '11px', fontWeight: '600', color: 'var(--text-secondary)', display: 'block', marginBottom: '6px' }}>
                                Quick Adjust (e.g. forgot to log reps):
                            </label>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                                {(backlogEditModal.counter.quickSteps || [1, 5, 10, 25]).map(step => (
                                    <button
                                        key={`sub-${step}`}
                                        type="button"
                                        className="secondary"
                                        onClick={() => setBacklogEditModal(prev => prev ? { ...prev, newBacklog: prev.newBacklog - step } : null)}
                                        style={{
                                            padding: '6px 10px',
                                            borderRadius: '6px',
                                            fontSize: '12px',
                                            fontWeight: '600',
                                            background: 'color-mix(in srgb, var(--ink) 5%, transparent)'
                                        }}
                                        title={`Logged ${step} previously`}
                                    >
                                        -{step} {backlogEditModal.counter.unit || 'reps'}
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>

                    <div className="modal-form-actions" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="secondary" onClick={() => setBacklogEditModal(null)}>
                            Cancel
                        </button>
                        <button
                            type="submit"
                            className="primary"
                            style={{ padding: '8px 20px', borderRadius: '8px', fontWeight: '700' }}
                        >
                            Save carried over
                        </button>
                    </div>
                </form>
            )}
        </BaseModal>
    );
}

/** Modal 4: Log with Reason (When & Why). */
export function ReasonModal({reasonModal, setReasonModal, onSubmit}: {
    reasonModal: ReasonEntry | null; setReasonModal: Setter<ReasonEntry>; onSubmit: (e: React.FormEvent) => void;
}) {
    return (
        <BaseModal
            isOpen={!!reasonModal}
            onClose={() => setReasonModal(null)}
            maxWidth="380px"
            bodyClassName="modal-body-fixed-footer"
            title={reasonModal ? `Log ${reasonModal.counter.name}` : ''}
        >
            {reasonModal && (
                <form onSubmit={onSubmit} className="modal-form-layout">
                    <div className="modal-form-content">
                        <div>
                            <label className="form-label form-label--tight form-label--bold">
                                Amount to add
                            </label>
                            <input
                                type="number"
                                value={reasonModal.amount}
                                onChange={e => setReasonModal(prev => prev ? { ...prev, amount: Number(e.target.value) || 1 } : null)}
                                style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                                required
                            />
                        </div>

                        <div>
                            <label className="form-label form-label--tight form-label--bold">
                                Why / Trigger Reason (optional)
                            </label>
                            <input
                                type="text"
                                value={reasonModal.why}
                                onChange={e => setReasonModal(prev => prev ? { ...prev, why: e.target.value } : null)}
                                placeholder="e.g. Bored waiting for build, Tired after lunch"
                                autoFocus
                                style={{ width: '100%', padding: '8px 12px', borderRadius: '8px', fontSize: '14px' }}
                            />
                        </div>

                        {/* Preset Reason Quick Chips */}
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            {['Bored', 'Procrastinating', 'Tired', 'Habit', 'Stressed'].map(reason => (
                                <button
                                    key={reason}
                                    type="button"
                                    onClick={() => setReasonModal(prev => prev ? { ...prev, why: reason } : null)}
                                    style={{
                                        padding: '4px 8px',
                                        fontSize: '11px',
                                        borderRadius: '6px',
                                        background: 'color-mix(in srgb, var(--ink) 6%, transparent)',
                                        border: '1px solid var(--panel-border)',
                                        color: 'var(--text-secondary)',
                                        cursor: 'pointer'
                                    }}
                                >
                                    {reason}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="modal-form-actions" style={{ justifyContent: 'flex-end' }}>
                        <button type="button" className="secondary" onClick={() => setReasonModal(null)}>
                            Cancel
                        </button>
                        <button type="submit" className="primary" style={{ padding: '8px 18px', borderRadius: '8px' }}>
                            Record Entry
                        </button>
                    </div>
                </form>
            )}
        </BaseModal>
    );
}
