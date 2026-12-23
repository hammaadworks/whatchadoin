import {dispatchAppEvent} from './events';

/**
 * The header's "Wallet goal" button opens Money's wallet view (D144). Money is lazy-loaded, so on the first tap from
 * another tab the pane is not listening yet: the request waits here until it mounts (it used to take a second tap).
 */
let pending = false;

export function openWalletView() {
    pending = true;
    dispatchAppEvent('open-wallet-view');
}

/** Called by the Money pane on mount and on the event: true once per request. */
export function takeWalletViewRequest(): boolean {
    const was = pending;
    pending = false;
    return was;
}
