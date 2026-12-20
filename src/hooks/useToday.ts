import {useEffect, useState} from 'react';
import {todayYmd} from '../utils/localDate';

/** Today's local date that turns over at midnight while a screen stays open (a tick at 12:01 am goes to the new day). */
export function useToday(): string {
    const [today, setToday] = useState(todayYmd);
    useEffect(() => {
        const timer = window.setInterval(() => setToday(todayYmd()), 30_000); // same value: React skips the render
        return () => window.clearInterval(timer);
    }, []);
    return today;
}
