import {confirmThen} from './askConfirm';
import {storageManager} from '../services/storageManager';
import * as React from 'react';

import { Archive, ArchiveRestore, ChevronDown, Layers, Plus, Settings, Copy, Trash2 } from 'lucide-react';
import { runTool } from '../services/sharedTools';
import { toast } from '../utils/toast';
import { isReservedRoutineName } from '../services/memoScope';
import BaseModal from './BaseModal';

export interface Routine {
  id: string;
  name: string;
  desc: string;
  start: string;
  end: string;
  routineGoals: any[];
  habits: any[];
  templates: any[];
  activeTemplateId: string;
  dayMapping: Record<string, string>;
  archivedAt?: string;
}

/** "3 Dec" from a local YYYY-MM-DD. */
const shortDate = (ymd: string) => new Date(`${ymd}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

export interface RoutineModalProps {
  showRoutineModal: boolean;
  setShowRoutineModal: (show: boolean) => void;
  routineModalView: 'list' | 'edit';
  setRoutineModalView: (view: 'list' | 'edit') => void;
  routines: Routine[];
  setRoutines: (routines: Routine[]) => void;
  activeRoutineId: string;
  setActiveRoutineId: (id: string) => void;
  editingRoutineId: string | null;
  setEditingRoutineId: (id: string | null) => void;
  activeRoutine: Routine;
  lifeGoals?: any[];
}

export default function RoutineModal({
  showRoutineModal,
  setShowRoutineModal,
  routineModalView,
  setRoutineModalView,
  routines,
  setRoutines,
  activeRoutineId,
  setActiveRoutineId,
  editingRoutineId,
  setEditingRoutineId,
  activeRoutine,
  lifeGoals: _lifeGoals,
}: RoutineModalProps) {
  const editRoutine = routines.find((r: Routine) => r.id === (editingRoutineId || activeRoutineId)) || activeRoutine;
  
  const handleUpdate = (updates: Partial<Routine>) => {
    setRoutines(routines.map((r: Routine) => r.id === editRoutine.id ? { ...r, ...updates } : r));
  };

  const liveRoutines = routines.filter((r: Routine) => !r.archivedAt);
  const archivedRoutines = routines.filter((r: Routine) => r.archivedAt);
  const canArchive = liveRoutines.length > 1;

  // same shared tools as the assistant and the MCP, so the rules (never the last live one, delete only archived) hold everywhere
  const archive = (r: Routine) => {
    if (runTool('archive_routine', { routineId: r.id })) toast(`Archived ${r.name}`, () => runTool('archive_routine', { routineId: r.id, archived: false }));
  };
  const restore = (r: Routine) => {
    if (runTool('archive_routine', { routineId: r.id, archived: false })) toast(`Restored ${r.name}`);
  };
  const remove = (r: Routine) => confirmThen({
    title: `Delete ${r.name}?`,
    message: 'Its habits, schedule, logs and memos are deleted for good. This cannot be undone.',
    confirmText: 'Delete',
    isDanger: true,
    onConfirm: () => {
      if (runTool('delete_routine', { routineId: r.id })) storageManager.updateMemos(r.id, [], []);
    },
  });

  return (
    <BaseModal
      isOpen={showRoutineModal}
      onClose={() => setShowRoutineModal(false)}
      maxWidth="480px"
      title={
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <Layers size={18} style={{ verticalAlign: 'middle', marginRight: '8px', color: 'var(--accent)' }} /> 
          {routineModalView === 'edit' ? 'Edit Routine' : 'Your Routines'}
        </div>
      }
    >
      {routineModalView === 'list' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {liveRoutines.map((r: Routine) => (
            <div 
              key={r.id} 
              onClick={() => {
                setActiveRoutineId(r.id);
                setShowRoutineModal(false);
              }}
              style={{ display: 'flex', gap: '8px', alignItems: 'center', padding: '12px 16px', background: activeRoutineId === r.id ? 'color-mix(in srgb, var(--accent) 10%, transparent)' : 'color-mix(in srgb, var(--ink) 8%, transparent)', border: activeRoutineId === r.id ? '1px solid var(--accent)' : '1px solid var(--panel-border)', borderRadius: '8px', cursor: 'pointer' }}
            >
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: '600', overflowWrap: 'anywhere', color: activeRoutineId === r.id ? 'var(--accent)' : 'var(--text-strong)' }}>{r.name}</div>
                <div style={{ fontSize: '11px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                  {r.start && r.end ? `${r.start} to ${r.end}` : 'No Dates Set'}
                </div>
              </div>
              <button 
                onClick={(e: React.MouseEvent) => {
                  e.stopPropagation();
                  setEditingRoutineId(r.id);
                  setRoutineModalView('edit');
                }}
                className="icon-btn routine-row-btn"
                aria-label={`Edit ${r.name}`}
              >
                <Settings size={14} color="var(--text-secondary)" />
              </button>
              {canArchive && (
                <button
                  type="button"
                  onClick={(e: React.MouseEvent) => { e.stopPropagation(); archive(r); }}
                  className="icon-btn routine-row-btn"
                  aria-label={`Archive ${r.name}`}
                  title={`Archive ${r.name}`}
                >
                  <Archive size={14} />
                </button>
              )}
            </div>
          ))}
          
          <button 
            onClick={() => {
              const newId = Date.now().toString();
              setRoutines([...routines, {
                id: newId,
                name: `Routine ${routines.length + 1}`,
                desc: '',
                start: '',
                end: '',
                routineGoals: [],
                habits: [],
                templates: [{ id: 't1', name: 'Vanilla whatchadoin', blocks: [] }],
                activeTemplateId: 't1',
                dayMapping: { Monday: '', Tuesday: '', Wednesday: '', Thursday: '', Friday: '', Saturday: '', Sunday: '' }
              }]);
              setActiveRoutineId(newId);
              setEditingRoutineId(newId);
              setRoutineModalView('edit');
            }}
            style={{ marginTop: '8px', padding: '16px', background: 'transparent', border: '1px dashed var(--panel-border)', borderRadius: '8px', color: 'var(--text-secondary)', fontWeight: 'bold', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', cursor: 'pointer' }}
          >
            <Plus size={16} /> Create New Routine
          </button>

          {archivedRoutines.length > 0 && (
            <details className="routine-archive">
              <summary>
                <span className="routine-archive-label">Archived · {archivedRoutines.length}</span>
                <ChevronDown size={14} className="routine-archive-chev" aria-hidden="true" />
              </summary>
              <ul className="routine-archive-list">
                {archivedRoutines.map((r: Routine) => (
                  <li key={r.id} className="routine-archive-row">
                    <div className="routine-archive-text">
                      <span className="routine-archive-name">{r.name}</span>
                      <span className="routine-archive-date">Archived {shortDate(r.archivedAt!)}</span>
                    </div>
                    <button type="button" className="secondary routine-restore-btn" onClick={() => restore(r)} aria-label={`Restore ${r.name}`}>
                      <ArchiveRestore size={14} aria-hidden="true" /> Restore
                    </button>
                    <button type="button" className="icon-btn routine-delete-btn" onClick={() => remove(r)} aria-label={`Delete ${r.name}`} title={`Delete ${r.name}`}>
                      <Trash2 size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div>
            <label className="form-label form-label--tight form-label--bold">Routine Name</label>
            <input name="auto_field_24" type="text" value={editRoutine.name} onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleUpdate({ name: e.target.value })} onBlur={(e: React.FocusEvent<HTMLInputElement>) => { const n = e.target.value.trim(); handleUpdate({ name: isReservedRoutineName(n) ? `${n} routine` : n }); }} style={{ width: '100%', padding: '10px', background: 'color-mix(in srgb, var(--ink) 8%, transparent)', border: '1px solid var(--panel-border)', borderRadius: '8px', color: 'var(--text-strong)', fontSize: '14px' }} />
            {isReservedRoutineName(editRoutine.name) && (
              <div role="status" style={{ fontSize: '12px', color: 'var(--text-secondary)', marginTop: '4px' }}>
                "Life" and "Public" are memo words, so this routine will be saved as "{editRoutine.name.trim()} routine".
              </div>
            )}
          </div>
          <div>
            <label className="form-label form-label--tight form-label--bold">Description (optional)</label>
            <input name="auto_field_25" type="text" value={editRoutine.desc || ''} onChange={(e: React.ChangeEvent<HTMLInputElement>) => handleUpdate({ desc: e.target.value })} onBlur={(e: React.FocusEvent<HTMLInputElement>) => handleUpdate({ desc: e.target.value.trim() })} style={{ width: '100%', padding: '10px', background: 'color-mix(in srgb, var(--ink) 8%, transparent)', border: '1px solid var(--panel-border)', borderRadius: '8px', color: 'var(--text-strong)', fontSize: '14px' }} />
          </div>
          <div style={{ display: 'flex', gap: '12px' }}>
            <div style={{ flex: 1 }}>
              <label className="form-label form-label--tight form-label--bold">Start Date</label>
              <input name="auto_field_26" 
                type="date" 
                value={editRoutine.start || ''} 
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  const newStart = e.target.value;
                  const updates: Partial<Routine> = { start: newStart };
                  if (!newStart) {
                    updates.end = '';
                  } else if (editRoutine.end && newStart > editRoutine.end) {
                    updates.end = newStart;
                  }
                  handleUpdate(updates);
                }} 
                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.preventDefault()}
                onClick={(e: React.MouseEvent<HTMLInputElement>) => { if ('showPicker' in e.currentTarget) { (e.currentTarget as any).showPicker(); } }}
                style={{ width: '100%', padding: '10px', background: 'color-mix(in srgb, var(--ink) 8%, transparent)', border: '1px solid var(--panel-border)', borderRadius: '8px', color: 'var(--text-strong)', cursor: 'pointer' }} 
              />
            </div>
            <div style={{ flex: 1 }}>
              <label className="form-label form-label--tight form-label--bold">End Date</label>
              <input name="auto_field_27" 
                type="date" 
                min={editRoutine.start || ''}
                value={editRoutine.end || ''} 
                disabled={!editRoutine.start}
                onChange={(e: React.ChangeEvent<HTMLInputElement>) => {
                  const newEnd = e.target.value;
                  if (editRoutine.start && newEnd && newEnd < editRoutine.start) {
                    handleUpdate({ end: editRoutine.start });
                  } else {
                    handleUpdate({ end: newEnd });
                  }
                }}
                onKeyDown={(e: React.KeyboardEvent<HTMLInputElement>) => e.preventDefault()}
                onClick={(e: React.MouseEvent<HTMLInputElement>) => { if ('showPicker' in e.currentTarget && editRoutine.start) { (e.currentTarget as any).showPicker(); } }}
                style={{ width: '100%', padding: '10px', background: 'color-mix(in srgb, var(--ink) 8%, transparent)', border: '1px solid var(--panel-border)', borderRadius: '8px', color: 'var(--text-strong)', cursor: editRoutine.start ? 'pointer' : 'not-allowed', opacity: editRoutine.start ? 1 : 0.5 }} 
              />
            </div>
          </div>

          <div style={{ marginTop: '12px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <button 
              onClick={() => {
                setRoutineModalView('list');
              }} 
              className="primary" 
              style={{ flex: '1 1 100%', padding: '12px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '8px', fontSize: '14px', fontWeight: 'bold' }}
            >
              Save Routine
            </button>

            <button
              type="button"
              onClick={() => { archive(editRoutine); setRoutineModalView('list'); }}
              disabled={!canArchive}
              className="secondary"
              style={{ flex: '1 1 calc(50% - 4px)', padding: '10px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '8px', fontSize: '13px', border: '1px solid var(--panel-border)', opacity: canArchive ? 1 : 0.5, cursor: canArchive ? 'pointer' : 'not-allowed' }}
            >
              <Archive size={14} /> Archive
            </button>

            <button 
              onClick={() => {
                const newId = Date.now().toString();
                // the copy gets its own copies of the routine's JSON memos (vault memos follow the routine name)
                const {routineMemos, routineFolders} = storageManager.getMemos(editRoutine.id);
                if (routineMemos.length || routineFolders.length) storageManager.updateMemos(newId, routineMemos.map(n => ({...n, id: crypto.randomUUID()})), routineFolders);
                setRoutines([...routines, { ...editRoutine, id: newId, name: `${editRoutine?.name} (Copy)` }]);
                setActiveRoutineId(newId);
                setRoutineModalView('list');
              }} 
              className="secondary" 
              style={{ flex: '1 1 calc(50% - 4px)', padding: '10px', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '8px', borderRadius: '8px', fontSize: '13px', border: '1px solid var(--panel-border)' }}
            >
              <Copy size={14} /> Duplicate
            </button>

            {!canArchive && (
              <div role="note" style={{ flex: '1 1 100%', fontSize: '12px', color: 'var(--text-secondary)' }}>
                Your only active routine can't be archived. Create another first.
              </div>
            )}
          </div>
        </div>
      )}
    </BaseModal>
  );
}
