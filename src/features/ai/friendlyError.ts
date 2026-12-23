/** Provider errors in plain words, with the next step. The raw text stays in the console. */
export function friendlyError(raw: string): string {
    console.error('[whatchadoin_ai]', raw);
    if (/\b(503|529)\b|UNAVAILABLE|overloaded|high demand/i.test(raw)) return 'This model is busy right now. Tap Send again, or pick another model at the top.';
    if (/\b429\b|quota|rate.?limit|RESOURCE_EXHAUSTED/i.test(raw)) return 'Too many requests for this key or plan. Wait a minute, or pick another model at the top.';
    if (/\b(401|403)\b|api key|invalid.*key|PERMISSION_DENIED|UNAUTHENTICATED/i.test(raw) && !/No API key/.test(raw)) return 'The provider rejected the key. Check it in AI Config (tap the model name at the top → Add or change models).';
    if (/\b404\b|not found|does not exist/i.test(raw)) return 'That model name was not found. Pick another model at the top, or fix its name in Add or change models.';
    if (/No API key/.test(raw)) return 'This model has no key yet. Tap the model name at the top → Add or change models.';
    if (/Failed to fetch|NetworkError|network/i.test(raw)) return 'No connection. Check your internet and tap Send again.';
    return raw.length > 240 ? raw.slice(0, 240) + '…' : raw;
}
