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

    return (
        <div
            className={`item-card ${goal.completed ? 'scratched' : ''}`}
            style={{
                minHeight: 'var(--row-h)',
                padding: '6px 0',
                display: 'flex',
                alignItems: 'center',
                ...bgStyle
            }}
        >
            <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', minWidth: 0}}>
                <div style={{display: 'flex', gap: '8px', alignItems: 'center', flex: 1, minWidth: 0}}>
                    <OrderControls
                        canMoveUp={canMoveUp}
                        canMoveDown={canMoveDown}
                        onMoveUp={onMoveUp || (() => {})}
                        onMoveDown={onMoveDown || (() => {})}
                        disabled={isReorderDisabled}
                    />

                    <input
                        name="auto_field_9"
                        type="checkbox"
                        className="checkbox-square"
                        checked={goal.completed || false}
                        onChange={() => onToggle(goal.id)}
                        aria-label={`Done: ${goal.name}`}
                        style={{flexShrink: 0}}
                    />
                    <div 
                        onClick={(e) => {
                            e.stopPropagation();
                            if (onCardClick) onCardClick(goal);
                        }}
                        style={{
                            flex: 1,
                            minWidth: 0,
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'center',
                            cursor: 'pointer'
                        }}
                    >
                        <span className="item-title clamp-2" title={goal.name}>
                            {goal.name}
                        </span>
                        {goal.desc && (
                            <span className="item-sub clamp-1" title={goal.desc}>
                                {goal.desc}
                            </span>
                        )}
                    </div>
                </div>
                <div className="item-meta">
                    {timeInfo && (
                        <span className="meta-text" title={timeInfo.fullText}>
                            {timeInfo.isCompleted && <span aria-hidden="true">✓ </span>}
                            {timeInfo.formatted}
                        </span>
                    )}
                    {linkedCount > 0 && (
                        <button
                            type="button"
                            className="meta-link"
                            onClick={(e) => {
                                e.stopPropagation();
                                onBadgeClick(goal.id);
                            }}
                            title="Linked routine goals and habits (open)"
                            aria-label={`${linkedCount} linked, open`}
                        >
                            {linkedCount}
                        </button>
                    )}
                    <button className="icon-btn tap-target" onClick={() => onEdit(goal)} aria-label={`Edit ${goal.name}`}>
                        <Pencil size={16}/>
                    </button>
                </div>
            </div>
        </div>
    );
}
