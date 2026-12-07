// Compile-time checks (run by `tsc -b`, never imported): a wrong app event name or detail must not type-check.
import { dispatchAppEvent } from '../utils/events';

export function _appEventTypeChecks() {
    dispatchAppEvent('fab:add-money');
    dispatchAppEvent('navigate-to-milestone', { date: '2026-12-07' });
    // @ts-expect-error the old misspelling the Money FAB never matched
    dispatchAppEvent('fab:add-money-goal');
    // @ts-expect-error the assistant's dispatch tools used this name; nothing listened
    dispatchAppEvent('whatchadoin_content_dispatch_updated');
    // @ts-expect-error a milestone jump needs its date
    dispatchAppEvent('navigate-to-milestone');
}
