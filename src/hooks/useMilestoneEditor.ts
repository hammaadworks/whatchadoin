import {useCallback, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction} from 'react';
import {EMPTY_MILESTONE, type MilestoneForm} from '../utils/milestoneHelpers';
import {startsPublicIn} from '../utils/publicItems';
import {confirmThen} from '../components/askConfirm';
import {isMilestonePublic, setMilestonePublic, type PublicMilestones} from '../utils/publicItems';
import {storageManager} from '../services/storageManager';
import {ymdLocal} from '../utils/localDate';
import {dispatchAppEvent} from '../utils/events';
import type {Routine} from '../types/routine';

/** The milestone being edited: where it sits, and the name/tag it had when opened (to find its repeats). */
export interface EditingMilestone {
    dateStr: string;
    idx: number;
    originalName: string;
    originalTag: string;
}

type Milestones = Record<string, string>;

interface Options {
    /** the milestones as the pane sees them (passed in, or the active routine's) */
    milestones: Milestones;
    milestonesPublic: PublicMilestones;
    setMilestones?: Dispatch<SetStateAction<Milestones>>;
    updateActiveRoutine?: (updates: Partial<Routine>) => void;
    /** after a save: the dates it landed on, so the pane can show them */
    onSaved: (targetDates: string[], isRepeating: boolean, dateStr: string) => void;
    /** Public Mode: a new milestone starts public so it stays in view (D108) */
    isPublicView?: boolean;
}

const WITH_TAG = /^\*\*@([^*]+)\*\*\s*-\s*\*\*([^*]+)\*\*(?:\s*\n([\s\S]*))?$/;
const WITHOUT_TAG = /^\*\*([^*]+)\*\*(?:\s*\n([\s\S]*))?$/;

/** A stored block `**@tag** - **[x] name**  \ndesc` split into its raw parts (tag untrimmed, name with its [x] mark). */
function splitBlock(block: string): { tag: string; rawName: string; desc: string } {
    const withTag = block.match(WITH_TAG);
    const withoutTag = block.match(WITHOUT_TAG);
    const tag = withTag ? (withTag[1] || '') : '';
    const rawName = withTag ? (withTag[2] || '') : (withoutTag ? (withoutTag[1] || '') : (block || ''));
    const desc = withTag
        ? (withTag[3] || '').trim().replace(/ {2}\n/g, '\n')
        : (withoutTag ? (withoutTag[2] || '').trim().replace(/ {2}\n/g, '\n') : '');
    return {tag, rawName, desc};
}

/** Lower-cased tag and name without its [x]/[ ] mark: what "the same milestone" means across dates. */
function blockIdentity(block: string): { tag: string; name: string; done: boolean } {
    const {tag, rawName} = splitBlock(block);
    return {
        tag: tag.trim().toLowerCase(),
        name: rawName.replace(/^\[(x| )\]\s*/, '').trim().toLowerCase(),
        done: rawName.startsWith('[x] ')
    };
}

const formatBlock = (tag: string, name: string, desc: string) =>
    `${tag ? `**@${tag}** - ` : ''}**${name}**${desc ? `  \n${desc}` : ''}`;

const weekdayOf = (date: string) => (date ? new Date(date + 'T00:00:00').getDay() : 4);

/** The milestone form: its state, the dates a repeat covers, and open / save / delete. */
export function useMilestoneEditor({milestones, milestonesPublic, setMilestones, updateActiveRoutine, onSaved, isPublicView}: Options) {
    const [isOpen, setIsOpen] = useState(false);
    const [editing, setEditing] = useState<EditingMilestone | null>(null);
    const [form, setForm] = useState<MilestoneForm>({...EMPTY_MILESTONE});

    /** Milestone text and its Public switches in one write, so no reader ever sees a switch without its milestone. */
    const commit = (next: Milestones, from: Array<[string, string]>, to: {dates: string[]; block: string} | null, isPublic: boolean) => {
        storageManager.updateState(prev => ({...prev, milestones: next, milestonesPublic: setMilestonePublic(prev.milestonesPublic, from, to, isPublic)}));
        if (setMilestones) setMilestones(next);
        if (updateActiveRoutine) updateActiveRoutine({milestones: next}); // only milestones: a render-time copy of the routine could undo a newer edit
    };

    const close = () => {
        setIsOpen(false);
        setEditing(null);
    };

    const openNew = useCallback((date: string) => {
        setEditing(null);
        setForm({...EMPTY_MILESTONE, date, repeatDay: weekdayOf(date), isPublic: startsPublicIn('milestone', isPublicView)});
        setIsOpen(true);
    }, [isPublicView]);

    const openEdit = (dateStr: string, idx: number, block: string) => {
        const {tag, rawName, desc} = splitBlock(block);
        const done = rawName.startsWith('[x] ');
        const name = done
            ? rawName.substring(4)
            : (rawName.startsWith('[ ] ') ? rawName.substring(4) : rawName);

        setEditing({dateStr, idx, originalName: name, originalTag: tag});
        setForm({...EMPTY_MILESTONE, date: dateStr, tag: tag || '', name: name || '', desc: desc || '', done, repeatDay: weekdayOf(dateStr), isPublic: isMilestonePublic(milestonesPublic, dateStr, block)});
        setIsOpen(true);
    };

    const matchingOccurrences = useMemo(() => {
        if (!editing) return [];
        const targetName = (editing.originalName || form.name || '').trim().toLowerCase();
        if (!targetName) return [];
        const targetTag = (editing.originalTag || form.tag || '').trim().toLowerCase();
        const matches: Array<{ dateStr: string; blockIdx: number }> = [];

        Object.entries(milestones).forEach(([dStr, content]) => {
            if (!content || typeof content !== 'string') return;
            content.split('\n\n').forEach((block, idx) => {
                if (!block.trim()) return;
                const {tag, name} = blockIdentity(block);
                if (name === targetName && (!targetTag || tag === targetTag)) {
                    matches.push({ dateStr: dStr, blockIdx: idx });
                }
            });
        });
        return matches;
    }, [editing, form.name, form.tag, milestones]);

    const repeatingDates = useMemo(() => {
        if (!form.isRepeating || !form.date || !form.endDate) return [];
        if (form.date > form.endDate) return [];
        const results: string[] = [];
        const interval = Math.max(1, Number(form.repeatInterval) || 1);
        const unit = form.repeatUnit || 'weeks';
        const end = new Date(form.endDate + 'T00:00:00');

        if (unit === 'days') {
            const cur = new Date(form.date + 'T00:00:00');
            while (cur <= end && results.length < 500) {
                results.push(ymdLocal(cur));
                cur.setDate(cur.getDate() + interval);
            }
        } else {
            const targetDay = Number(form.repeatDay ?? 4);
            const cur = new Date(form.date + 'T00:00:00');
            // Advance to first matching weekday on or after start date
            while (cur.getDay() !== targetDay) {
                cur.setDate(cur.getDate() + 1);
            }
            const stepDays = interval * 7;
            while (cur <= end && results.length < 500) {
                results.push(ymdLocal(cur));
                cur.setDate(cur.getDate() + stepDays);
            }
        }
        return results;
    }, [form.isRepeating, form.date, form.endDate, form.repeatInterval, form.repeatUnit, form.repeatDay]);

    const deleteOne = () => {
        if (!editing) return;

        confirmThen({
            title: 'Delete Milestone',
            message: 'Are you sure you want to delete this milestone?',
            isDanger: true,
            onConfirm: () => {
                const {dateStr, idx} = editing;
                const next = {...milestones};
                const blocks = (next[dateStr] || '').split('\n\n');
                const [removed = ''] = blocks.splice(idx, 1);
                next[dateStr] = blocks.join('\n\n');
                if (!next[dateStr].trim()) delete next[dateStr];

                commit(next, [[dateStr, removed]], null, false);
                close();
            },
        });
    };

    const deleteAllMatching = () => {
        if (!editing) return;
        const targetName = (editing.originalName || form.name).trim();
        const targetTag = (editing.originalTag || form.tag || '').trim().toLowerCase();

        confirmThen({
            title: 'Delete All Matching Events',
            message: `Are you sure you want to delete all ${matchingOccurrences.length} occurrences of "${targetName}"?`,
            isDanger: true,
            confirmText: `Delete All (${matchingOccurrences.length})`,
            onConfirm: () => {
                const normalizedTargetName = targetName.toLowerCase();
                const next = {...milestones};
                const removed: Array<[string, string]> = [];

                Object.keys(next).forEach(dStr => {
                    const content = next[dStr];
                    if (!content || typeof content !== 'string') return;
                    const kept = content.split('\n\n').filter(block => {
                        if (!block.trim()) return false;
                        const {tag, name} = blockIdentity(block);
                        const matches = name === normalizedTargetName && (!targetTag || tag === targetTag);
                        if (matches) removed.push([dStr, block]);
                        return !matches;
                    });
                    if (kept.length === 0) delete next[dStr];
                    else next[dStr] = kept.join('\n\n');
                });

                commit(next, removed, null, false);
                close();
            },
        });
    };

    const save = (e: FormEvent) => {
        e.preventDefault();
        if (!form.date || !form.name) return;

        const isRepeating = Boolean(form.isRepeating);
        if (isRepeating && (!form.endDate || repeatingDates.length === 0)) return;

        const dateStr = form.date;
        const name = form.name.trim();
        const desc = form.desc.trim().replace(/\n{2,}/g, '\n');
        const tag = (form.tag || '').trim();
        const newBlock = formatBlock(tag, form.done ? `[x] ${name}` : name, desc);

        const next = {...milestones};
        // the Public switch follows the milestone: cleared where it was, set where it is now
        const publicFrom: Array<[string, string]> = [];
        let publicDates: string[] = isRepeating ? repeatingDates : [dateStr];
        const appendTo = (d: string) => {
            const current = next[d] || '';
            next[d] = current ? current + '\n\n' + newBlock : newBlock;
        };
        // a repeat never adds the same block twice on one day
        const appendRepeats = () => {
            for (const d of repeatingDates) {
                if (!(next[d] || '').split('\n\n').filter(Boolean).includes(newBlock)) appendTo(d);
            }
        };

        if (editing) {
            const {dateStr: oldDate, idx} = editing;
            const targetName = (editing.originalName || '').trim().toLowerCase();
            const targetTag = (editing.originalTag || '').trim().toLowerCase();

            if (form.applyToAllMatching && !isRepeating) {
                publicDates = [];
                Object.keys(next).forEach(dStr => {
                    const content = next[dStr];
                    if (!content || typeof content !== 'string') return;
                    next[dStr] = content.split('\n\n').map(block => {
                        if (!block.trim()) return block;
                        const id = blockIdentity(block);
                        if (id.name === targetName && (!targetTag || id.tag === targetTag)) {
                            publicFrom.push([dStr, block]);
                            publicDates.push(dStr);
                            return formatBlock(tag, id.done ? `[x] ${name}` : name, desc);
                        }
                        return block;
                    }).join('\n\n');
                });
            } else {
                const oldBlocks = (next[oldDate] || '').split('\n\n');
                publicFrom.push([oldDate, oldBlocks[idx] || '']);
                oldBlocks.splice(idx, 1);
                next[oldDate] = oldBlocks.join('\n\n');

                if (isRepeating) appendRepeats();
                else appendTo(dateStr);
            }
        } else if (isRepeating) {
            appendRepeats();
        } else {
            appendTo(dateStr);
        }

        Object.keys(next).forEach(k => {
            if (!next[k]?.trim()) delete next[k];
        });

        commit(next, publicFrom, {dates: publicDates, block: newBlock}, !!form.isPublic);
        dispatchAppEvent('whatchadoin_milestones_updated', next);

        setForm({...EMPTY_MILESTONE});
        close();
        onSaved(isRepeating ? repeatingDates : [dateStr], isRepeating, dateStr);
    };

    return {
        isOpen, setIsOpen, editing, setEditing, form, setForm,
        matchingOccurrences, repeatingDates,
        openNew, openEdit, close, save, deleteOne, deleteAllMatching
    };
}

export type MilestoneEditor = ReturnType<typeof useMilestoneEditor>;
