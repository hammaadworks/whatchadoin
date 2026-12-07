/** 'YYYY-MM-DD' in the user's own time zone (toISOString() is UTC: in India it says "yesterday" before 5:30 am). */
export const ymdLocal = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
