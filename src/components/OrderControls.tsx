import { ChevronUp, ChevronDown } from 'lucide-react';

export interface OrderControlsProps {
    canMoveUp: boolean;
    canMoveDown: boolean;
    onMoveUp: () => void;
    onMoveDown: () => void;
    disabled?: boolean;
}

// Inline on purpose: shell.css's .order-controls .order-btn sizes (28px, --tap) never applied; this keeps them that way.
const ORDER_BTN_SIZE = {minWidth: '24px', minHeight: '24px'} as const;

export function OrderControls({
    canMoveUp,
    canMoveDown,
    onMoveUp,
    onMoveDown,
    disabled = false
}: OrderControlsProps) {
    const isUpDisabled = disabled || !canMoveUp;
    const isDownDisabled = disabled || !canMoveDown;

    return (
        <div
            className="order-controls"
            onClick={(e) => e.stopPropagation()}
            onPointerDown={(e) => e.stopPropagation()}
        >
            <button
                type="button"
                className="order-btn order-btn-up"
                disabled={isUpDisabled}
                onClick={(e) => {
                    e.stopPropagation();
                    if (!isUpDisabled) onMoveUp();
                }}
                title={!isUpDisabled ? 'Move up' : undefined}
                aria-label="Move up"
                style={ORDER_BTN_SIZE}
            >
                <ChevronUp size={13} strokeWidth={2.5} />
            </button>
            <button
                type="button"
                className="order-btn order-btn-down"
                disabled={isDownDisabled}
                onClick={(e) => {
                    e.stopPropagation();
                    if (!isDownDisabled) onMoveDown();
                }}
                title={!isDownDisabled ? 'Move down' : undefined}
                aria-label="Move down"
                style={ORDER_BTN_SIZE}
            >
                <ChevronDown size={13} strokeWidth={2.5} />
            </button>
        </div>
    );
}

export default OrderControls;
