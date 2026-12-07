import type {TemplateBlock} from '../../types/routine';

export interface LaidOutBlock extends TemplateBlock {
    originalId?: string;
    actualStartTime?: number;
    actualDuration?: number;
    isWrapFirst?: boolean;
    isWrapSecond?: boolean;
    colIndex?: number;
    width?: number;
    left?: number;
}

/** Shortest a block is ever drawn, in px; also used for overlap so short blocks never draw over their neighbours. */
export const MIN_BLOCK_PX = 32; // one readable line: title + time (D60 elastic scale)

export function getLayout(blocks: TemplateBlock[], zoom = 1): LaidOutBlock[] {
    if (!blocks || blocks.length === 0) return [];

    const processedBlocks: LaidOutBlock[] = [];
    blocks.forEach(b => {
        if (b.startTime + b.duration > 1440) {
            processedBlocks.push({
                ...b,
                originalId: b.id,
                duration: 1440 - b.startTime,
                actualStartTime: b.startTime,
                actualDuration: b.duration,
                isWrapFirst: true
            });
            processedBlocks.push({
                ...b,
                id: b.id + '_wrap',
                originalId: b.id,
                startTime: 0,
                duration: b.startTime + b.duration - 1440,
                actualStartTime: b.startTime,
                actualDuration: b.duration,
                isWrapSecond: true
            });
        } else {
            processedBlocks.push({...b, originalId: b.id, actualStartTime: b.startTime, actualDuration: b.duration});
        }
    });

    const sorted = [...processedBlocks].sort((a, b) => a.startTime - b.startTime || b.duration - a.duration);
    // The elastic scale (utils/timelineScale) gives every block its minimum height inside its own minutes,
    // so columns are needed only for blocks that really overlap in time; touching blocks stack.
    void zoom;
    const drawnEnd = (b: LaidOutBlock) => b.startTime + b.duration;
    const groups: LaidOutBlock[][] = [];
    let currentGroup: LaidOutBlock[] = [];
    let currentGroupEnd = 0;

    sorted.forEach(block => {
        if (currentGroup.length === 0) {
            currentGroup.push(block);
            currentGroupEnd = drawnEnd(block);
        } else if (block.startTime < currentGroupEnd) {
            currentGroup.push(block);
            currentGroupEnd = Math.max(currentGroupEnd, drawnEnd(block));
        } else {
            groups.push(currentGroup);
            currentGroup = [block];
            currentGroupEnd = drawnEnd(block);
        }
    });
    if (currentGroup.length > 0) groups.push(currentGroup);

    const laidOutBlocks: LaidOutBlock[] = [];
    groups.forEach(group => {
        const columns: LaidOutBlock[][] = [];
        group.forEach(block => {
            let placed = false;
            for (let i = 0; i < columns.length; i++) {
                const col = columns[i];
                if (!col) continue;
                const lastBlock = col[col.length - 1];
                if (!lastBlock || drawnEnd(lastBlock) <= block.startTime) {
                    col.push(block);
                    block.colIndex = i;
                    placed = true;
                    break;
                }
            }
            if (!placed) {
                block.colIndex = columns.length;
                columns.push([block]);
            }
        });

        const numCols = columns.length;
        group.forEach(block => {
            block.width = 100 / numCols;
            block.left = (block.colIndex || 0) * block.width;
            laidOutBlocks.push(block);
        });
    });

    return laidOutBlocks;
}
