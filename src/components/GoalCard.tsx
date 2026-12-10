import * as React from 'react';
import { Pencil } from 'lucide-react';
import { getCardBgStyle, formatCompactDuration } from '../utils';
import OrderControls from './OrderControls';

interface Goal {
    id: string;
    name: string;
    color?: string;
    completed?: boolean;
    completedAt?: string;
    createdAt?: string;
    isPublic?: boolean;
    desc?: string;

    [key: string]: any;
}

interface GoalCardProps {
    goal: Goal;
    index: number;
    linkedCount: number;
    onToggle: (id: string) => void;
    onEdit: (goal: Goal) => void;
    onBadgeClick: (id: string) => void;
    onCardClick?: (goal: Goal) => void;
    canMoveUp?: boolean;
    canMoveDown?: boolean;
    onMoveUp?: () => void;
    onMoveDown?: () => void;
    isReorderDisabled?: boolean;
    // Legacy props for compatibility
    draggable?: boolean;
    onDragStart?: (e: React.DragEvent, index: number) => void;
    onDragEnter?: (e: React.DragEvent, index: number) => void;
    onDragEnd?: () => void;
    isDragOver?: boolean;
    isDragging?: boolean;
    dropDirection?: 'up' | 'down';
}

export default function GoalCard({
    goal,
    index: _index,
    linkedCount,
    onToggle,
    onEdit,
    onBadgeClick,
    onCardClick,
    canMoveUp = false,
    canMoveDown = false,
    onMoveUp,
    onMoveDown,
    isReorderDisabled = false
}: GoalCardProps) {
    const hex = goal.color || 'var(--accent)';
    const bgStyle = getCardBgStyle(hex);
    const timeInfo = formatCompactDuration(goal.createdAt, goal.completedAt, goal.completed, goal.id);

    // "2M" reads as minutes next to "45m" elsewhere; spell months out on the quiet line
    const age = timeInfo?.formatted.replace(/^(\d+)M$/, '$1 mo');

    return (
        <div className={`item-card goal-row ${goal.completed ? 'scratched' : ''}`} style={bgStyle}>
            <input
                name="auto_field_9"
                type="checkbox"
                className="checkbox-square"
                checked={goal.completed || false}
                onChange={() => onToggle(goal.id)}
                aria-label={`Done: ${goal.name}`}
            />
            <div className="goal-row-text" onClick={(e) => {
                e.stopPropagation();
                if (onCardClick) onCardClick(goal);
            }}>
                <span className="item-title">{goal.name}</span>{/* goal names are never cut (his rule 2026-12-10) */}
                {(age || goal.desc || linkedCount > 0) && (
                    <span className="goal-row-sub">
                        {age && (
                            <span className="goal-row-age" title={timeInfo!.fullText}>
                                {timeInfo!.isCompleted && <span aria-hidden="true">✓ </span>}{age}
                            </span>
                        )}
                        {linkedCount > 0 && (
                            <button type="button" className="meta-link" title="Linked routine goals and habits (open)"
                                    aria-label={`${linkedCount} linked, open`}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        onBadgeClick(goal.id);
                                    }}>
                                {linkedCount} linked
                            </button>
                        )}
                        {goal.desc && <span className="goal-row-desc" title={goal.desc}>{goal.desc}</span>}
                    </span>
                )}
            </div>
            {/* rarely used: shown on hover / keyboard focus with a mouse, always on touch (index.css .goal-row-tools) */}
            <div className="goal-row-tools">
                <OrderControls
                    canMoveUp={canMoveUp}
                    canMoveDown={canMoveDown}
                    onMoveUp={onMoveUp || (() => {})}
                    onMoveDown={onMoveDown || (() => {})}
                    disabled={isReorderDisabled}
                />
                <button className="icon-btn tap-target" onClick={() => onEdit(goal)} aria-label={`Edit ${goal.name}`}>
                    <Pencil size={16}/>
                </button>
            </div>
        </div>
    );
}
