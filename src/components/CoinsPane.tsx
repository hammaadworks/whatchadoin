import {dispatchAppEvent} from '../utils/events';
import {hasPublicTag} from '../utils/publicItems';
import {ymdLocal} from '../utils/localDate';
import React, {useEffect, useMemo, useState} from "react";
import { storageManager } from "../services/storageManager";
import {
    Area,
    AreaChart,
    Bar,
    BarChart,
    CartesianGrid,
    Cell,
    ComposedChart,
    Line,
    LineChart,
    Pie,
    PieChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis
} from "recharts";
import {
    ArrowRight,
    Award,
    BarChart3,
    Calendar,
    CheckCircle2,
    ChevronDown,
    ChevronRight,
    ChevronsDownUp,
    ChevronsUpDown,
    Download,
    Ellipsis,
    Eye,
    EyeOff,
    Filter,
    Flame,
    Lightbulb,
    Lock,
    Pencil,
    PieChart as PieIcon,
    Plus,
    Target,
    Trash2,
    TrendingUp,
    Wallet,
    X
} from "lucide-react";
import {useCurrency} from "../hooks/useCurrency";
import type { CoinsEntry } from "../types/coins";
import {analyseCoins, buildMonths, coinsSignals, missingRanges, nowParts, sourceLabel, isNoEarningsSource, isValidEntry} from "../utils/coinsModel";
import {MissingBanner, MonthGrid, MonthSheet, applyMonthDraft, zeroRowsFor} from "./coins/CoinsMonths";
export type { CoinsEntry };

export interface CoinsStats {
    total: number;
    avgPerCareerMonth: number;
    avgPerLoggedMonth: number;
    bestYear: { total: number; year: number };
    highest: { total: number; year: number; month: number; sources?: string[] };
    lowestNonZero: { total: number; year: number; month: number };
    careerMonths: number;
    monthsLogged: number;
    positiveMonthsLogged: number;
    zeroMonthsLogged: number;
    unloggedMonthsCount: number;
    coveragePct: number;
    yearTrend: Array<{ year: number; total: number }>;
    yoyGrowth: Array<{ year: number; pct: number }>;
    stackedByYear: any[];
    allSources: string[];
    missingRanges: any[];
    loggedSet: Set<string>;
    positiveMonthSet: Set<string>;
    zeroMonthSet: Set<string>;
    byMonthMap: Record<string, { total: number; sources: string[]; notes: string[] }>;
    sourceBreakdown: Array<{ name: string; value: number; pct: number }>;
    trendLine: Array<{ label: string; total: number; year: number; month: number }>;
    cumulative: Array<{ label: string; cumulative: number; year: number; month: number }>;
    longestGap: number;
    currentPositiveStreak: number;
    longestPositiveStreak: number;
    topSource?: { name: string; value: number; pct: number };
    sortedMonthTotals: Array<{ year: number; month: number; total: number; sources: string[] }>;
    trailing12Mean: number;
    trailing12StdDev: number;
    volatilityCV: number;
    momentum3MoAvg: number;
    momentum12MoAvg: number;
    momentumRatio: number;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const CAREER_START_YEAR = 2015;
const CAREER_START_MONTH = 1;
const NOW = new Date();
const CURRENT_YEAR = NOW.getFullYear();
const CURRENT_MONTH = NOW.getMonth() + 1;
const TODAY_STR = ymdLocal(NOW);
const YEARS = Array.from({length: CURRENT_YEAR - CAREER_START_YEAR + 3}, (_, i) => CAREER_START_YEAR + i);
const COINS_SECTIONS_KEY = "whatchadoin.coins.sections";
const PALETTE = ["var(--money)", "var(--accent)", "#8AA9C9", "var(--danger)", "#A78BC9", "#E5A84B", "#6FA3A0", "#D97706"];

function monthKey(y: number, m: number) {
    return `${y}-${m}`;
}

function addMonthsToToday(months: number) {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    return ymdLocal(d);
}

function monthsBetween(sy: number, sm: number, ey: number, em: number) {
    const out: Array<{ year: number; month: number }> = [];
    let y = sy;
    let m = sm;
    const startIdx = sy * 12 + sm;
    const endIdx = ey * 12 + em;
    if (startIdx > endIdx) return out;
    while (y * 12 + m <= endIdx) {
        out.push({year: y, month: m});
        m++;
        if (m > 12) {
            m = 1;
            y++;
        }
    }
    return out;
}

export default function CoinsPane({
                                      isPublicView, walletTotal, onNavigateToMoneyGoals, walletGoals = []
                                  }: {
    isPublicView?: boolean; walletTotal?: number; onNavigateToMoneyGoals?: () => void; walletGoals?: any[];
}) {
    const {formatCurrency, currencySymbol} = useCurrency();

    const [coinsEntries, setEntries] = useState<CoinsEntry[]>([]);
    const [isRevealed, setIsRevealed] = useState(false);
    const [loaded, setLoaded] = useState(false);
    const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "error">("idle");

    const [sheetKey, setSheetKey] = useState<string | null>(null);
    const [expandedYear, setExpandedYear] = useState<number | null>(CURRENT_YEAR);
    const [coinsTargets, setTargets] = useState<Record<string, number>>({});

    // Sections: the entry form opens on demand (never remembered); the rest remember open/closed per viewer.
    // Analytics start collapsed so Coins opens on "this month" and "Log earnings".
    const [openSections, setOpenSections] = useState(() => {
        const defaults = {form: false, signals: true, overview: false, targets: false, ledger: false};
        try {
            const saved = JSON.parse(localStorage.getItem(COINS_SECTIONS_KEY) || "null");
            if (saved && typeof saved === "object") {
                for (const k of ["signals", "overview", "targets", "ledger"] as const) {
                    if (typeof saved[k] === "boolean") defaults[k] = saved[k];
                }
            }
        } catch {
            // storage unavailable: use the defaults
        }
        return defaults;
    });

    useEffect(() => {
        try {
            const {form: _form, ...remembered} = openSections;
            localStorage.setItem(COINS_SECTIONS_KEY, JSON.stringify(remembered));
        } catch {
            // storage unavailable: state lives for this visit only
        }
    }, [openSections]);

    const toggleSection = (key: keyof typeof openSections) => {
        setOpenSections(prev => ({...prev, [key]: !prev[key]}));
    };

    const setAllSections = (open: boolean) => {
        setOpenSections(prev => ({
            ...prev, signals: open, overview: open, targets: open, ledger: open
        }));
    };

    const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
    const toolsMenuRef = React.useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!toolsMenuOpen) return;
        const onDown = (e: PointerEvent) => {
            if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) setToolsMenuOpen(false);
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setToolsMenuOpen(false);
                toolsMenuRef.current?.querySelector<HTMLElement>(".coins-tools-btn")?.focus();
            }
        };
        document.addEventListener("pointerdown", onDown);
        window.addEventListener("keydown", onKey);
        return () => {
            document.removeEventListener("pointerdown", onDown);
            window.removeEventListener("keydown", onKey);
        };
    }, [toolsMenuOpen]);

    // Targets section view controls
    const [targetActiveTab, setTargetActiveTab] = useState<"yearly" | "wallet" | "career">("yearly");
    const [showAllTargetYears, setShowAllTargetYears] = useState(false);
    const [yearlyChartMode, setYearlyChartMode] = useState<"annual" | "monthly">("annual");

    // Wallet goals funding calculator state (MULTİ-SELECT, EDITABLE TARGET AMOUNT, EDITABLE DEADLINE)
    const pendingWalletGoals = useMemo(() => {
        return walletGoals.filter((g: any) => {
            const cost = Number(g.cost || 0);
            return cost > 0 && !g.isCompleted && !g.completed;
        });
    }, [walletGoals]);

    const [selectedGoalIds, setSelectedGoalIds] = useState<Set<string>>(() => {
        return new Set(pendingWalletGoals.map(g => g.id));
    });

    // Sync selectedGoalIds if goals are loaded late
    useEffect(() => {
        if (pendingWalletGoals.length > 0) {
            setSelectedGoalIds(prev => {
                if (prev.size === 0) {
                    return new Set(pendingWalletGoals.map(g => g.id));
                }
                return prev;
            });
        }
    }, [pendingWalletGoals]);

    const selectedGoalsSum = useMemo(() => {
        return pendingWalletGoals
            .filter(g => selectedGoalIds.has(g.id))
            .reduce((sum, g) => sum + (Number(g.cost) || 0), 0);
    }, [pendingWalletGoals, selectedGoalIds]);

    const [customTargetAmount, setCustomTargetAmount] = useState<string>("");
    const [targetDeadline, setTargetDeadline] = useState<string>(() => addMonthsToToday(6));

    const effectiveTargetAmount = useMemo(() => {
        if (customTargetAmount.trim() !== "") {
            const parsed = parseFloat(customTargetAmount);
            return isNaN(parsed) ? 0 : parsed;
        }
        return selectedGoalsSum;
    }, [customTargetAmount, selectedGoalsSum]);

    // Forward-Looking Wallet Funding Calculator (Strictly forward from TODAY, ZERO past run-rate account)
    const walletFundingCalc = useMemo(() => {
        if (effectiveTargetAmount <= 0) {
            return {
                targetAmount: 0,
                daysRemaining: 0,
                monthsRemaining: 0,
                neededPerMonth: 0,
                neededPerDay: 0,
                targetDateFormatted: "—",
                error: "Select at least one goal or enter a target amount."
            };
        }

        const today = new Date();
        today.setHours(0, 0, 0, 0);

        const targetDateObj = new Date(targetDeadline);
        targetDateObj.setHours(23, 59, 59, 999);

        const msDiff = targetDateObj.getTime() - today.getTime();
        if (isNaN(msDiff) || msDiff <= 0) {
            return {
                targetAmount: effectiveTargetAmount,
                daysRemaining: 0,
                monthsRemaining: 0,
                neededPerMonth: 0,
                neededPerDay: 0,
                targetDateFormatted: "—",
                error: "Target deadline must be in the future."
            };
        }

        const daysRemaining = Math.max(1, Math.ceil(msDiff / (1000 * 60 * 60 * 24)));
        const monthsRemaining = Math.max(0.1, daysRemaining / 30.4375);

        const neededPerDay = Math.round(effectiveTargetAmount / daysRemaining);
        const neededPerMonth = Math.round(effectiveTargetAmount / monthsRemaining);

        const targetDateFormatted = targetDateObj.toLocaleDateString("en-US", {
            day: "numeric", month: "short", year: "numeric"
        });

        return {
            targetAmount: effectiveTargetAmount,
            daysRemaining,
            monthsRemaining,
            neededPerMonth,
            neededPerDay,
            targetDateFormatted,
            error: null
        };
    }, [effectiveTargetAmount, targetDeadline]);

    // Career Average Target Calculator state
    const [calcTarget, setCalcTarget] = useState("");

    // Ledger filters
    const [filters, setFilters] = useState({
        source: "all", fromYear: CAREER_START_YEAR, toYear: CURRENT_YEAR + 1, minAmount: "", maxAmount: "", search: ""
    });
    const [showFilters, setShowFilters] = useState(false);

    useEffect(() => {
        setIsRevealed(false);
    }, [isPublicView]);

    useEffect(() => {
        const reload = () => {
            try {
                const coins = storageManager.getCoins();
                if (coins.entries) setEntries(coins.entries);
                if (coins.targets) setTargets(coins.targets);
            } catch {
                // fresh ledger
            } finally {
                setLoaded(true);
            }
        };

        reload();
        const handleCoinsUpdated = () => reload();
        const unsub = storageManager.subscribe((state) => {
            if (state.coins.entries) setEntries(state.coins.entries);
            if (state.coins.targets) setTargets(state.coins.targets);
        });
        const handleFab = () => setSheetKey(monthKey(CURRENT_YEAR, CURRENT_MONTH));

        window.addEventListener("whatchadoin_coins_updated", handleCoinsUpdated);
        window.addEventListener("fab:add-coins", handleFab);
        return () => {
            unsub();
            window.removeEventListener("whatchadoin_coins_updated", handleCoinsUpdated);
            window.removeEventListener("fab:add-coins", handleFab);
        };
    }, []);

    async function persistTargets(next: any) {
        setTargets(next);
        try {
            storageManager.updateCoinsTargets(next);
            dispatchAppEvent('whatchadoin_coins_updated');
        } catch {
            // failed
        }
    }

    async function persist(next: CoinsEntry[]) {
        setEntries(next);
        setSaveState("saving");
        try {
            storageManager.updateCoinsEntries(next);
            dispatchAppEvent('whatchadoin_coins_updated');
            setSaveState("saved");
            setTimeout(() => setSaveState("idle"), 1200);
        } catch {
            setSaveState("error");
            setTimeout(() => setSaveState("idle"), 2000);
        }
    }

    function csvEscape(v: any) {
        const s = String(v ?? "");
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }

    function exportCSV() {
        const rows = [["Year", "Month", "Amount", "Source", "Notes"]];
        [...coinsEntries].sort((a, b) => (a.year - b.year) || (a.month - b.month)).forEach(e => {
            rows.push([e.year as any, MONTHS[e.month - 1], e.amount as any, e.source, e.notes || ""]);
        });
        const csv = rows.map(r => r.map(csvEscape).join(",")).join("\n");
        const blob = new Blob([csv], {type: "text/csv"});
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `coins-ledger-${ymdLocal(new Date())}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    }

    function removeEntry(id: string) {
        void persist(coinsEntries.filter(en => en.id !== id));
    }

    const handleFillMissingRange = (r: { startYear: number; startMonth: number }) => setSheetKey(monthKey(r.startYear, r.startMonth));
    const startEdit = (en: CoinsEntry) => setSheetKey(monthKey(en.year, en.month));

    // Public / Private Visibility
    const isCoinPublic = (e: CoinsEntry) => hasPublicTag(e.notes) || hasPublicTag(e.source);
    const visibleEntries = useMemo(() => {
        // A malformed row (no year/month) is skipped, never allowed to crash the tab.
        const valid = coinsEntries.filter(isValidEntry);
        if (!isPublicView || isRevealed) return valid;
        return valid.filter(isCoinPublic);
    }, [coinsEntries, isPublicView, isRevealed]);

    // Dynamic Timeline: smoothly extends up to max entry year/month (so Oct 2026 or future months are never cut off!)
    const dynamicTimeline = useMemo(() => {
        let maxYear = CURRENT_YEAR;
        let maxMonth = CURRENT_MONTH;
        visibleEntries.forEach(e => {
            if (e.year > maxYear) {
                maxYear = e.year;
                maxMonth = e.month;
            } else if (e.year === maxYear && e.month > maxMonth) {
                maxMonth = e.month;
            }
        });
        return monthsBetween(CAREER_START_YEAR, CAREER_START_MONTH, maxYear, maxMonth);
    }, [visibleEntries]);

    // Deep, Intelligent Financial Analytics Engine
    const stats: CoinsStats | null = useMemo(() => {
        if (visibleEntries.length === 0) return null;
        const total = visibleEntries.reduce((s: number, e: CoinsEntry) => s + e.amount, 0);

        // Group by month
        const byMonthTotals: Record<string, { total: number; sources: Set<string>; notes: string[] }> = {};
        visibleEntries.forEach(e => {
            const k = monthKey(e.year, e.month);
            if (!byMonthTotals[k]) byMonthTotals[k] = {total: 0, sources: new Set(), notes: []};
            byMonthTotals[k]!.total += e.amount;
            if (e.source) byMonthTotals[k]!.sources.add(e.source);
            if (e.notes) byMonthTotals[k]!.notes.push(e.notes);
        });

        const monthTotalsArr = Object.entries(byMonthTotals).map(([k, v]) => {
            const [y, m] = k.split("-").map(Number);
            return {
                year: y || CURRENT_YEAR,
                month: m || CURRENT_MONTH,
                total: v.total,
                sources: Array.from(v.sources),
                notes: v.notes
            };
        });

        const monthsLogged = monthTotalsArr.length;
        // Strictly positive earning months (amount > 0)
        const positiveMonthTotalsArr = monthTotalsArr.filter(m => m.total > 0);
        const positiveMonthsLogged = positiveMonthTotalsArr.length;
        // Documented zero-earning months (amount === 0 - honest broke / hiatus records)
        const zeroMonthTotalsArr = monthTotalsArr.filter(m => m.total === 0);
        const zeroMonthsLogged = zeroMonthTotalsArr.length;

        // Career average: all career timeline months count, unlogged or 0 count as $0
        const careerMonths = Math.max(1, dynamicTimeline.length);
        const avgPerCareerMonth = Math.round(total / careerMonths);
        const avgPerLoggedMonth = positiveMonthsLogged > 0 ? Math.round(total / positiveMonthsLogged) : 0;
        // Career logging coverage: all months the user took effort to document in ledger (including honest ₹0 entries)
        const coveragePct = Math.min(100, Math.round((monthsLogged / careerMonths) * 100));
        const unloggedMonthsCount = Math.max(0, careerMonths - monthsLogged);

        const byMonthMap: Record<string, { total: number; sources: string[]; notes: string[] }> = {};
        monthTotalsArr.forEach(m => {
            byMonthMap[monthKey(m.year, m.month)] = {
                total: m.total, sources: m.sources, notes: m.notes
            };
        });

        const highest = monthTotalsArr.reduce((a, b) => (b.total > a.total ? b : a), monthTotalsArr[0] || {
            year: CURRENT_YEAR, month: CURRENT_MONTH, total: 0, sources: [] as string[], notes: [] as string[]
        });

        const lowestNonZero = positiveMonthTotalsArr.reduce((a, b) => (b.total < a.total ? b : a), positiveMonthTotalsArr[0] || {
            year: CURRENT_YEAR, month: CURRENT_MONTH, total: 0
        });

        // Year totals & YoY growth
        const byYear: Record<number, number> = {};
        visibleEntries.forEach(e => {
            byYear[e.year] = (byYear[e.year] || 0) + e.amount;
        });

        const yearTrend = Object.keys(byYear).map(Number).sort((a, b) => a - b).map(y => ({
            year: y, total: Math.round(byYear[y] || 0)
        }));

        const yoyGrowth: Array<{ year: number; pct: number }> = [];
        for (let i = 1; i < yearTrend.length; i++) {
            const prev = yearTrend[i - 1];
            const cur = yearTrend[i];
            if (prev && cur && prev.total > 0) {
                yoyGrowth.push({
                    year: cur.year, pct: Math.round(((cur.total - prev.total) / prev.total) * 100)
                });
            }
        }

        const bestYear = yearTrend.reduce((a, b) => (b.total > a.total ? b : a), yearTrend[0] || {
            year: CURRENT_YEAR,
            total: 0
        });

        // Source breakdown
        const bySource: Record<string, number> = {};
        visibleEntries.forEach(e => {
            if (!(Number(e.amount) > 0)) return; // ₹0 rows are not a source of income
            const name = sourceLabel(e.source);
            bySource[name] = (bySource[name] || 0) + e.amount;
        });
        const sourceBreakdown = Object.entries(bySource)
            .map(([name, value]) => ({
                name, value: Math.round(value), pct: (value / total) * 100
            }))
            .sort((a, b) => b.value - a.value);

        const sourceByYear: Record<number, Record<string, number>> = {};
        visibleEntries.forEach(e => {
            if (!sourceByYear[e.year]) sourceByYear[e.year] = {};
            const yObj = sourceByYear[e.year]!;
            if (!(Number(e.amount) > 0)) return;
            const name = sourceLabel(e.source);
            yObj[name] = (yObj[name] || 0) + e.amount;
        });
        const allSources = [...new Set(visibleEntries.filter(e => Number(e.amount) > 0).map(e => sourceLabel(e.source)))];
        const stackedByYear = Object.keys(sourceByYear).map(Number).sort((a, b) => a - b).map(y => {
            const row: Record<string, any> = {year: y};
            allSources.forEach(s => {
                row[s] = Math.round(sourceByYear[y]?.[s] || 0);
            });
            return row;
        });

        const sortedMonthTotals = [...monthTotalsArr].sort((a, b) => (a.year - b.year) || (a.month - b.month));
        const trendLine = sortedMonthTotals.map(m => ({
            label: `${MONTHS[m.month - 1]} '${String(m.year).slice(2)}`,
            total: Math.round(m.total),
            year: m.year,
            month: m.month
        }));

        let running = 0;
        const cumulative = dynamicTimeline.map(({year, month}) => {
            const k = monthKey(year, month);
            running += byMonthTotals[k]?.total || 0;
            return {
                label: `${MONTHS[month - 1]} '${String(year).slice(2)}`, cumulative: Math.round(running), year, month
            };
        });

        // Gaps & Streaks (STRICTLY checking amount > 0, 0 earning does NOT count as a positive streak!)
        const positiveMonthSet = new Set(positiveMonthTotalsArr.map(m => monthKey(m.year, m.month)));
        const zeroMonthSet = new Set(zeroMonthTotalsArr.map(m => monthKey(m.year, m.month)));
        const loggedSet = new Set(Object.keys(byMonthTotals));

        let longestGap = 0;
        let curGap = 0;
        dynamicTimeline.forEach(({year, month}) => {
            if (positiveMonthSet.has(monthKey(year, month))) {
                curGap = 0;
            } else {
                curGap++;
                longestGap = Math.max(longestGap, curGap);
            }
        });

        // Calculate active positive earning streak
        let currentPositiveStreak = 0;
        for (let i = dynamicTimeline.length - 1; i >= 0; i--) {
            const item = dynamicTimeline[i];
            if (item && positiveMonthSet.has(monthKey(item.year, item.month))) {
                currentPositiveStreak++;
            } else {
                break;
            }
        }

        // Longest positive earning streak in history
        let longestPositiveStreak = 0;
        let tempStreak = 0;
        dynamicTimeline.forEach(({year, month}) => {
            if (positiveMonthSet.has(monthKey(year, month))) {
                tempStreak++;
                longestPositiveStreak = Math.max(longestPositiveStreak, tempStreak);
            } else {
                tempStreak = 0;
            }
        });

        const missingRanges: any[] = [];
        let curRange: any = null;
        dynamicTimeline.forEach(({year, month}) => {
            // A month is truly missing only if it is NOT logged in the ledger at all (honest ₹0 entries are NOT missing!)
            const isMissing = !loggedSet.has(monthKey(year, month));
            if (isMissing) {
                if (curRange && curRange.endYear * 12 + curRange.endMonth === year * 12 + month - 1) {
                    curRange.endYear = year;
                    curRange.endMonth = month;
                    curRange.count++;
                } else {
                    if (curRange) missingRanges.push(curRange);
                    curRange = {startYear: year, startMonth: month, endYear: year, endMonth: month, count: 1};
                }
            } else if (curRange) {
                missingRanges.push(curRange);
                curRange = null;
            }
        });
        if (curRange) missingRanges.push(curRange);

        // Advanced Statistical Indicators: Trailing 12-Month Volatility (CV) & 3-Month Momentum
        const trailing12Months = sortedMonthTotals.filter(m => m.total > 0).slice(-12);
        let trailing12Mean = 0;
        let trailing12StdDev = 0;
        let volatilityCV = 0;
        if (trailing12Months.length >= 3) {
            trailing12Mean = trailing12Months.reduce((s, m) => s + m.total, 0) / trailing12Months.length;
            const variance = trailing12Months.reduce((s, m) => s + Math.pow(m.total - trailing12Mean, 2), 0) / trailing12Months.length;
            trailing12StdDev = Math.sqrt(variance);
            volatilityCV = trailing12Mean > 0 ? (trailing12StdDev / trailing12Mean) * 100 : 0;
        }

        const recent3 = sortedMonthTotals.filter(m => m.total > 0).slice(-3);
        const momentum3MoAvg = recent3.length > 0 ? recent3.reduce((s, m) => s + m.total, 0) / recent3.length : 0;
        const momentum12MoAvg = trailing12Mean > 0 ? trailing12Mean : avgPerCareerMonth;
        const momentumRatio = momentum12MoAvg > 0 ? (momentum3MoAvg / momentum12MoAvg) : 1;

        return {
            total,
            monthsLogged,
            positiveMonthsLogged,
            zeroMonthsLogged,
            unloggedMonthsCount,
            avgPerLoggedMonth,
            avgPerCareerMonth,
            coveragePct,
            highest,
            lowestNonZero,
            bestYear,
            yearTrend,
            yoyGrowth,
            stackedByYear,
            allSources,
            sourceBreakdown,
            trendLine,
            cumulative,
            longestGap,
            currentPositiveStreak,
            longestPositiveStreak,
            topSource: sourceBreakdown[0],
            missingRanges,
            loggedSet,
            positiveMonthSet,
            zeroMonthSet,
            byMonthMap,
            careerMonths,
            sortedMonthTotals,
            trailing12Mean: Math.round(trailing12Mean),
            trailing12StdDev: Math.round(trailing12StdDev),
            volatilityCV: Math.round(volatilityCV),
            momentum3MoAvg: Math.round(momentum3MoAvg),
            momentum12MoAvg: Math.round(momentum12MoAvg),
            momentumRatio
        };
    }, [visibleEntries, dynamicTimeline]);

    // Ledger filtered entries
    const filteredEntries = useMemo(() => {
        return visibleEntries.filter(e => {
            if (filters.source !== "all" && e.source !== filters.source) return false;
            if (e.year < filters.fromYear || e.year > filters.toYear) return false;
            if (filters.minAmount !== "" && e.amount < Number(filters.minAmount)) return false;
            if (filters.maxAmount !== "" && e.amount > Number(filters.maxAmount)) return false;
            if (filters.search.trim()) {
                const q = filters.search.toLowerCase();
                const matchNotes = (e.notes || "").toLowerCase().includes(q);
                const matchSrc = e.source.toLowerCase().includes(q);
                const matchMonth = MONTHS[e.month - 1]?.toLowerCase().includes(q);
                if (!matchNotes && !matchSrc && !matchMonth) return false;
            }
            return true;
        });
    }, [visibleEntries, filters]);

    const coinsEntriesByYear = useMemo(() => {
        const groups: Record<number, CoinsEntry[]> = {};
        filteredEntries.forEach(e => {
            if (!groups[e.year]) groups[e.year] = [];
            groups[e.year]!.push(e);
        });
        Object.keys(groups).forEach(y => {
            groups[Number(y)]!.sort((a, b) => a.month - b.month);
        });
        return groups;
    }, [filteredEntries]);

    const activeYears = useMemo(() => {
        return Object.keys(coinsEntriesByYear).map(Number).sort((a, b) => b - a);
    }, [coinsEntriesByYear]);

    const uniqueSources = useMemo(() => {
        return [...new Set(visibleEntries.map(e => e.source))].sort();
    }, [visibleEntries]);

    const filtersActive = filters.source !== "all" || filters.fromYear !== CAREER_START_YEAR || filters.toYear !== CURRENT_YEAR + 1 || filters.minAmount !== "" || filters.maxAmount !== "" || filters.search.trim() !== "";

    // Target vs actual chart data
    const targetComparisonData = useMemo(() => {
        if (!stats) return [];
        return stats.yearTrend.map(y => {
            const targetMo = Number(coinsTargets[String(y.year)] || 0);
            const annualTarget = targetMo * 12;
            const actual = y.total;
            let displayActual = actual;
            let displayTarget = annualTarget;

            if (yearlyChartMode === "monthly") {
                const monthsInYear = y.year === CURRENT_YEAR ? Math.max(1, CURRENT_MONTH) : 12;
                displayActual = Math.round(actual / monthsInYear);
                displayTarget = targetMo;
            }

            return {
                year: String(y.year),
                actual: displayActual,
                target: displayTarget > 0 ? displayTarget : null,
                isCurrent: y.year === CURRENT_YEAR
            };
        });
    }, [stats, coinsTargets, yearlyChartMode]);

    // Shared model (D77): the grid, the signals and the assistant read the same numbers.
    const monthCells = useMemo(() => buildMonths(visibleEntries, nowParts(), {year: CAREER_START_YEAR, month: CAREER_START_MONTH}), [visibleEntries]);
    const monthRanges = useMemo(() => missingRanges(monthCells), [monthCells]);
    const analysis = useMemo(() => analyseCoins(visibleEntries, coinsTargets), [visibleEntries, coinsTargets]);
    const signals = useMemo(() => coinsSignals(analysis, formatCurrency), [analysis, formatCurrency]);
    const sheetCell = sheetKey ? monthCells.find(c => c.key === sheetKey) ?? null : null;
    // Sources he has used, most recent first; "No earnings" is a toggle, not a source.
    const recentSources = useMemo(() => {
        const seen = new Map<string, number>();
        for (const e of visibleEntries) {
            if (isNoEarningsSource(e.source) || !String(e.source || "").trim()) continue;
            const at = e.year * 12 + e.month;
            const name = sourceLabel(e.source);
            seen.set(name, Math.max(seen.get(name) ?? 0, at));
        }
        return [...seen.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n);
    }, [visibleEntries]);
    const markMissingZero = () => {
        const keys = monthCells.filter(c => c.status === "missing").map(c => c.key);
        if (keys.length) void persist([...coinsEntries, ...zeroRowsFor(keys)]);
    };

    if (!loaded) {

        return (<div style={{padding: 40, textAlign: "center", color: "var(--text-secondary)"}} className="mono">
                Loading Coins Ledger...
            </div>);
    }

    if (isPublicView && !isRevealed) {
        return (<div className="coins-pane"
                     style={{padding: "60px 24px", textAlign: "center", maxWidth: "600px", margin: "0 auto"}}>
                <div style={{
                    width: "56px",
                    height: "56px",
                    borderRadius: "50%",
                    background: "color-mix(in srgb, var(--money) 10%, transparent)",
                    border: "1px solid color-mix(in srgb, var(--money) 30%, transparent)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    margin: "0 auto 20px"
                }}>
                    <Lock size={26} color="var(--money)"/>
                </div>

                <div style={{fontSize: "18px", fontWeight: 600, color: "var(--text-primary)", marginBottom: "8px"}}>
                    Coins Ledger is hidden in public view
                </div>

                <div style={{
                    fontSize: "13px",
                    maxWidth: "420px",
                    margin: "0 auto 24px",
                    lineHeight: 1.6,
                    color: "var(--text-secondary)"
                }}>
                    Your financial income and ledger entries are protected while in Public Mode.
                </div>

                <div
                    style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "12px",
                        background: "color-mix(in srgb, var(--ink) 5%, transparent)",
                        border: "1px solid var(--panel-border)",
                        padding: "10px 18px",
                        borderRadius: "24px",
                        cursor: "pointer",
                        userSelect: "none"
                    }}
                    onClick={() => setIsRevealed(true)}
                >
                    <span style={{
                        fontSize: "13px",
                        color: "var(--text-secondary)",
                        fontWeight: 500,
                        display: "flex",
                        alignItems: "center",
                        gap: "5px"
                    }}>
                        <EyeOff size={14}/> Hidden
                    </span>
                    <label className="ios-switch" onClick={(e) => e.stopPropagation()}>
                        <input type="checkbox" checked={isRevealed} onChange={(e) => setIsRevealed(e.target.checked)}/>
                        <span className="ios-slider"></span>
                    </label>
                    <span style={{
                        fontSize: "13px",
                        color: "var(--text-primary)",
                        fontWeight: 600,
                        display: "flex",
                        alignItems: "center",
                        gap: "6px"
                    }}>
                        <Eye size={14} color="var(--accent)"/> Reveal
                    </span>
                </div>
            </div>);
    }

    const currentYearTargetMonthly = Number(coinsTargets[String(CURRENT_YEAR)] || 0);
    const currentYearEarned = stats?.yearTrend.find(y => y.year === CURRENT_YEAR)?.total || 0;
    const currentYearTargetAnnual = currentYearTargetMonthly * 12;
    const currentYearPctMet = currentYearTargetAnnual > 0 ? (currentYearEarned / currentYearTargetAnnual) * 100 : 0;
    const missingMonthsCount = stats?.unloggedMonthsCount ?? Math.max(0, (stats?.careerMonths || 0) - (stats?.monthsLogged || 0));

    // This month, from app state only (no invented numbers): earned vs this year's monthly target.
    const thisMonthEarned = visibleEntries
        .filter(e => e.year === CURRENT_YEAR && e.month === CURRENT_MONTH)
        .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
    const thisMonthPct = currentYearTargetMonthly > 0 ? Math.min(100, (thisMonthEarned / currentYearTargetMonthly) * 100) : 0;
    const thisMonthLeft = Math.max(0, currentYearTargetMonthly - thisMonthEarned);
    const daysLeftInMonth = new Date(CURRENT_YEAR, CURRENT_MONTH, 0).getDate() - new Date().getDate() + 1;

    const openEntryForm = () => setSheetKey(monthKey(CURRENT_YEAR, CURRENT_MONTH));

    const openMonthlyTarget = () => {
        setTargetActiveTab("yearly");
        setOpenSections(prev => ({...prev, targets: true}));
        setTimeout(() => {
            const inputEl = document.getElementById("coins-target-current-year");
            if (inputEl) {
                inputEl.scrollIntoView({behavior: "smooth", block: "center"});
                inputEl.focus();
            }
        }, 100);
    };

    return (<div className="coins-pane" style={{padding: 0, flex: 1, overflowY: "auto", minHeight: 0, height: "100%"}}>
            {isPublicView && isRevealed && (<div style={{
                    background: "color-mix(in srgb, var(--money) 10%, transparent)",
                    borderBottom: "1px solid color-mix(in srgb, var(--money) 30%, transparent)",
                    padding: "10px 20px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "12px",
                    fontSize: "12.5px",
                    color: "var(--money)",
                    fontFamily: "var(--font-mono)"
                }}>
                    <div style={{display: "flex", alignItems: "center", gap: "8px"}}>
                        <Eye size={15}/>
                        <span>Coins Ledger temporarily revealed in Public Mode</span>
                    </div>
                    <div style={{display: "flex", alignItems: "center", gap: "8px", cursor: "pointer"}}
                         onClick={() => setIsRevealed(false)}>
                        <span style={{
                            fontSize: "12px",
                            color: "var(--text-primary)",
                            fontWeight: 600,
                            display: "flex",
                            alignItems: "center",
                            gap: "4px"
                        }}>
                            <EyeOff size={13}/> Hide
                        </span>
                        <label className="ios-switch" onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" checked={isRevealed}
                                   onChange={(e) => setIsRevealed(e.target.checked)}/>
                            <span className="ios-slider"></span>
                        </label>
                    </div>
                </div>)}

            <style>{`
                .coins-pane { flex: 1; overflow-y: auto; min-height: 0; height: 100%; }
                .coins-pane .row-btn { background: transparent; border: none; color: var(--text-secondary); padding: 6px; border-radius: 3px; display: flex; align-items: center; cursor: pointer; }
                .coins-pane .row-btn:hover { color: var(--text-primary); background: #262C33; }
                .coins-pane table { border-collapse: collapse; width: 100%; min-width: 460px; }
                .coins-pane th, .coins-pane td { text-align: left; padding: 9px 10px; font-size: 13.5px; white-space: nowrap; }
                .coins-pane td:nth-child(4) { white-space: normal; min-width: 140px; }
                .coins-pane th { color: var(--text-secondary); font-weight: 500; font-size: 11.5px; letter-spacing: 0.03em; border-bottom: 1px solid var(--panel-border); }
                .coins-pane tbody tr { border-bottom: 1px solid var(--surface-2); }
                .coins-pane tbody tr:hover { background: var(--surface-2); }
                .coins-pane input, .coins-pane select, .coins-pane textarea { width: 100%; box-sizing: border-box; min-width: 0; }

                .page-header { padding: 24px 16px 20px; }
                .page-body { padding: 18px 12px 40px; box-sizing: border-box; width: 100%; }
                .page-title { font-size: clamp(22px, 4vw, 32px); }
                .header-row { display: flex; flex-direction: column; gap: 16px; }
                .header-actions { width: 100%; align-items: flex-start; }
                .toolbar-btns { display: flex; flex-wrap: wrap; gap: 6px; }

                .form-header-row { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 10px; margin-bottom: 14px; }
                
                /* Edit single entry form grid */
                .edit-entry-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-bottom: 14px; width: 100%; box-sizing: border-box; }
                .edit-entry-field-notes { grid-column: 1 / -1; }
                @media (min-width: 720px) {
                    .edit-entry-grid { grid-template-columns: 100px 110px 140px 160px 1fr; align-items: end; }
                    .edit-entry-field-notes { grid-column: auto; }
                }

                /* Month Picker Banner */
                .month-picker-banner {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 12px;
                    align-items: center;
                    padding: 12px 14px;
                    background: var(--surface-2);
                    border: 1px solid var(--panel-border);
                    border-radius: 4px;
                    margin-bottom: 16px;
                    width: 100%;
                    box-sizing: border-box;
                }
                .month-picker-total {
                    grid-column: 1 / -1;
                    display: flex;
                    align-items: center;
                    justify-content: space-between;
                    padding-top: 8px;
                    border-top: 1px solid #242A32;
                    flex-wrap: wrap;
                    gap: 6px;
                }
                @media (min-width: 640px) {
                    .month-picker-banner {
                        grid-template-columns: 140px 140px 1fr;
                    }
                    .month-picker-total {
                        grid-column: auto;
                        justify-content: flex-end;
                        padding-top: 0;
                        border-top: none;
                        text-align: right;
                    }
                }

                /* Stream Row Cards */
                .stream-row-card {
                    display: grid;
                    grid-template-columns: 1fr 1fr auto;
                    gap: 10px;
                    align-items: end;
                    background: var(--surface-2);
                    border: 1px solid var(--panel-border);
                    padding: 10px 12px;
                    border-radius: 4px;
                    box-sizing: border-box;
                    width: 100%;
                }
                .stream-row-notes-col {
                    grid-column: 1 / -1;
                }
                .stream-row-delete-col {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                }
                @media (max-width: 719px) {
                    .stream-row-card {
                        grid-template-columns: 1fr 1fr auto;
                    }
                    .stream-row-delete-col {
                        grid-column: 3;
                        grid-row: 1;
                        align-self: end;
                        height: 38px;
                    }
                    .stream-row-notes-col {
                        grid-column: 1 / -1;
                        grid-row: 2;
                    }
                }
                @media (min-width: 720px) {
                    .stream-row-card {
                        grid-template-columns: 140px 160px 1fr 36px;
                        align-items: center;
                        padding: 8px 12px;
                    }
                    .stream-row-notes-col {
                        grid-column: auto;
                        grid-row: auto;
                    }
                    .stream-row-delete-col {
                        grid-column: auto;
                        grid-row: auto;
                        height: auto;
                    }
                }

                /* Range Endpoints Form */
                .range-endpoints {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 10px;
                    width: 100%;
                    box-sizing: border-box;
                }
                .range-field-endpoint {
                    grid-column: 1 / -1;
                }
                .range-endpoints-field-full {
                    grid-column: 1 / -1;
                }
                .range-endpoint-inner {
                    display: grid;
                    grid-template-columns: 1fr 1fr;
                    gap: 8px;
                    width: 100%;
                }
                @media (min-width: 860px) {
                    .range-endpoints {
                        grid-template-columns: 1.25fr 1.25fr 1fr 1fr;
                        gap: 12px;
                    }
                    .range-field-endpoint {
                        grid-column: auto;
                    }
                    .range-endpoint-inner {
                        display: flex;
                        gap: 6px;
                    }
                }

                /* Tabs scrollable on mobile */
                .command-tabs-bar {
                    display: flex;
                    border-bottom: 1px solid var(--panel-border);
                    margin-bottom: 16px;
                    gap: 4px;
                    overflow-x: auto;
                    -webkit-overflow-scrolling: touch;
                    padding-bottom: 2px;
                }
                .command-tabs-bar .nav-pill {
                    white-space: nowrap;
                    flex-shrink: 0;
                }

                .accordion-header {
                    display: flex;
                    justify-content: space-between;
                    align-items: center;
                    padding: 12px 14px;
                    background: var(--surface-2);
                    cursor: pointer;
                    user-select: none;
                    transition: background 0.15s ease;
                }

                .metrics-4-grid { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 12px; width: 100%; box-sizing: border-box; }
                .metrics-4-tile { background: var(--surface-2); border: 1px solid var(--panel-border); padding: 14px 16px; border-radius: 4px; min-width: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: space-between; box-sizing: border-box; }
                .metrics-4-tile .tile-title { font-size: 10.5px; color: var(--text-secondary); letter-spacing: 0.05em; line-height: 1.25; min-width: 0; }
                .target-kpi-grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; width: 100%; box-sizing: border-box; }
                .target-kpi-grid > div { min-width: 0; overflow: hidden; }
                .charts-grid-2 { display: grid; grid-template-columns: 1fr; gap: 16px; width: 100%; box-sizing: border-box; }
                .table-scroll { overflow-x: auto; -webkit-overflow-scrolling: touch; width: 100%; max-width: 100%; box-sizing: border-box; }
                .accordion-body-content { box-sizing: border-box; width: 100%; }

                @media (max-width: 480px) {
                    .metrics-4-grid { gap: 8px !important; }
                    .metrics-4-tile { padding: 10px 10px; }
                    .metrics-4-tile .tile-title { font-size: 9.5px; }
                    .accordion-body-content { padding: 14px 10px !important; }
                }

                @media (min-width: 640px) {
                    .accordion-header { padding: 13px 18px; }
                    .page-header { padding: 36px 28px 28px; }
                    .page-body { padding: 28px; }
                    .header-row { flex-direction: row; justify-content: space-between; align-items: flex-start; }
                    .header-actions { width: auto; align-items: flex-end; }
                    .target-kpi-grid { grid-template-columns: repeat(4, 1fr); }
                    .charts-grid-2 { grid-template-columns: 1fr 1fr; }
                }

                .tag-chip {
                    font-size: 10.5px;
                    font-weight: 600;
                    letter-spacing: 0.04em;
                    padding: 2px 8px;
                    border-radius: 3px;
                }
                .nav-pill {
                    background: transparent;
                    border: none;
                    padding: 6px 12px;
                    font-size: 11.5px;
                    cursor: pointer;
                    transition: all 0.15s ease;
                }
                .nav-pill.active {
                    background: var(--panel-border);
                    color: var(--text-primary);
                    font-weight: 600;
                }
                .nav-pill:not(.active) {
                    color: var(--text-secondary);
                }
            `}</style>

            {/* Mobile Wallet Banner */}
            {walletTotal !== undefined && onNavigateToMoneyGoals && (<div className="hide-on-desktop coins-wallet-banner" style={{
                    background: "var(--surface-2)",
                    borderBottom: "1px solid var(--panel-border)",
                    padding: "12px 16px",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center"
                }}>
                    <div style={{display: "flex", alignItems: "center", gap: 8}}>
                        <Wallet size={16} color="var(--money)"/>
                        <span style={{fontSize: 13, color: "var(--text-secondary)"}}>
                            Wallet Goals: <strong style={{color: "var(--text-strong)"}}>{formatCurrency(walletTotal)}</strong> remaining
                        </span>
                    </div>
                    <button onClick={onNavigateToMoneyGoals} style={{
                        background: "transparent",
                        border: "none",
                        color: "var(--money)",
                        fontSize: 13,
                        display: "flex",
                        alignItems: "center",
                        gap: 4
                    }}>
                        View Goals <ArrowRight size={14}/>
                    </button>
                </div>)}

            {/* Dashboard Header & Controls */}
            <div className="page-header" style={{
                background: "var(--surface-2)", borderBottom: "1px solid var(--panel-border)", position: "relative"
            }}>
                <div className="header-row" style={{maxWidth: 1080, margin: "0 auto"}}>
                    <div>
                        <div className="mono" style={{
                            fontSize: 11,
                            color: "var(--text-secondary)",
                            letterSpacing: "0.08em",
                            marginBottom: 6,
                            display: "flex",
                            alignItems: "center",
                            gap: 8
                        }}>
                            <span>{CAREER_START_YEAR} — {dynamicTimeline[dynamicTimeline.length - 1]?.year || CURRENT_YEAR}</span>
                            {saveState === "saving" && <span style={{color: "var(--money)"}}>Saving...</span>}
                            {saveState === "saved" && <span style={{color: "var(--accent)"}}>Saved</span>}
                        </div>
                        <h1 className="page-title" style={{
                            margin: 0,
                            fontFamily: "var(--font-serif)",
                            fontWeight: 400,
                            color: "var(--text-primary)",
                            lineHeight: 1.1
                        }}>
                            Coins
                        </h1>
                        <div className="coins-explainer" style={{fontSize: 13, color: "var(--text-secondary)", marginTop: 8}}>
                            Every month: what you earned, months with nothing earned, and months not logged yet. Tap a month to log it.
                        </div>
                    </div>

                    <div className="coins-tools" ref={toolsMenuRef}>
                        <button
                            type="button"
                            className="coins-tools-btn"
                            aria-label="Coins tools"
                            aria-haspopup="menu"
                            aria-expanded={toolsMenuOpen}
                            onClick={() => setToolsMenuOpen(o => !o)}
                        >
                            <Ellipsis size={20}/>
                        </button>
                        {toolsMenuOpen && (<div className="coins-tools-menu" role="menu">
                                <button type="button" role="menuitem" onClick={() => {
                                    setAllSections(true);
                                    setToolsMenuOpen(false);
                                }}>
                                    <ChevronsUpDown size={16}/> Expand all sections
                                </button>
                                <button type="button" role="menuitem" onClick={() => {
                                    setAllSections(false);
                                    setToolsMenuOpen(false);
                                }}>
                                    <ChevronsDownUp size={16}/> Collapse all sections
                                </button>
                                <button type="button" role="menuitem" onClick={() => {
                                    exportCSV();
                                    setToolsMenuOpen(false);
                                }}>
                                    <Download size={16}/> Export CSV
                                </button>
                            </div>)}
                    </div>
                </div>
            </div>

            <div className="page-body"
                 style={{maxWidth: 1080, margin: "0 auto", display: "flex", flexDirection: "column", gap: 20}}>

                {/* This month first: how it is going, and the one action */}
                <section className="coins-month" aria-labelledby="coins-month-title">
                    <div className="coins-month-head">
                        <h2 id="coins-month-title" className="coins-month-title">This month</h2>
                        <span className="coins-month-name">{MONTHS[CURRENT_MONTH - 1]} {CURRENT_YEAR}</span>
                    </div>
                    <div className="coins-month-amount">
                        <strong>{formatCurrency(thisMonthEarned)}</strong>
                        {currentYearTargetMonthly > 0 && <span> of {formatCurrency(currentYearTargetMonthly)}</span>}
                    </div>
                    {currentYearTargetMonthly > 0 ? (<>
                            <div className={`coins-month-bar${thisMonthPct >= 100 ? " is-met" : ""}`} role="progressbar"
                                 aria-label="This month against target" aria-valuemin={0} aria-valuemax={100}
                                 aria-valuenow={Math.round(thisMonthPct)}>
                                <span style={{width: `${thisMonthPct}%`}}/>
                            </div>
                            <div className="coins-month-meta">
                                {thisMonthLeft > 0
                                    ? <span><strong>{formatCurrency(thisMonthLeft)}</strong> left</span>
                                    : <span className="coins-month-met"><CheckCircle2 size={14}/> Target met</span>}
                                <span>{daysLeftInMonth} {daysLeftInMonth === 1 ? "day" : "days"} left</span>
                            </div>
                        </>) : (<button type="button" className="coins-month-set-target" onClick={openMonthlyTarget}>
                            <Target size={15}/> Set a monthly target
                        </button>)}
                    <button type="button" className="primary coins-month-log" onClick={openEntryForm}>
                        <Plus size={18}/> Log earnings
                    </button>
                </section>

                <MissingBanner ranges={monthRanges} onMarkZero={markMissingZero} onFill={handleFillMissingRange}/>

                <MonthGrid cells={monthCells} symbol={currencySymbol} fmt={formatCurrency} nowYear={CURRENT_YEAR}
                           onOpen={c => setSheetKey(c.key)}/>

                {sheetCell && (<MonthSheet
                    cell={sheetCell}
                    entries={coinsEntries}
                    cells={monthCells}
                    recentSources={recentSources}
                    fmt={formatCurrency}
                    onClose={() => setSheetKey(null)}
                    onNavigate={c => setSheetKey(c.key)}
                    onSave={(y, m, rows, alsoFill) => {
                        void persist(applyMonthDraft(coinsEntries, y, m, rows, alsoFill));
                        setExpandedYear(y);
                    }}
                />)}

                {/* Money signals: at most 4, computed by the shared model (same numbers the assistant sees) */}
                <AccordionSection
                    id="coins-money-signals"
                    isOpen={openSections.signals}
                    onToggle={() => toggleSection("signals")}
                    icon={<Lightbulb size={16} color="var(--money)"/>}
                    title={`MONEY SIGNALS (${signals.length})`}
                >
                    {signals.length === 0 ? (<div style={{color: "var(--text-tertiary)", fontSize: 13, padding: "12px 0"}}>
                            Log your earnings to see money signals here.
                        </div>) : (<ul className="coins-signals">
                            {signals.map(sg => (<li key={sg.id} className={`coins-signal is-${sg.tone}`}>
                                    <strong>{sg.title}</strong>
                                    <span>{sg.desc}</span>
                                </li>))}
                        </ul>)}
                </AccordionSection>

                {/* 2. SECTION: OVERVIEW METRICS, KEY INSIGHTS & SOURCE BREAKDOWN */}
                <AccordionSection
                    id="coins-overview-insights"
                    isOpen={openSections.overview}
                    onToggle={() => toggleSection("overview")}
                    icon={<BarChart3 size={16} color="var(--money)"/>}
                    title="OVERVIEW METRICS & REVENUE MIX"
                    badge={<span className="mono tag-chip" style={{background: "var(--panel-border)", color: "var(--money)"}}>
                            {formatCurrency(stats?.total || 0)} lifetime • {formatCurrency(stats?.avgPerCareerMonth || 0)}/mo
                        </span>}
                >
                    {/* The 4 Core Metric Tiles */}
                    <div className="metrics-4-grid" style={{marginBottom: 20}}>
                        <div className="metrics-4-tile">
                            <div>
                                <div style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    marginBottom: 6,
                                    gap: 6
                                }}>
                                    <span className="mono tile-title">
                                        TOTAL EARNED
                                    </span>
                                    <Wallet size={14} color="var(--money)" style={{flexShrink: 0}}/>
                                </div>
                                <div className="mono" style={{fontSize: "clamp(13px, 4.2vw, 22px)", fontWeight: 700, color: "var(--text-primary)", overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.2}}>
                                    {formatCurrency(stats?.total || 0)}
                                </div>
                            </div>
                            <div className="mono" style={{fontSize: 11, color: "var(--text-tertiary)", marginTop: 6, overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.3}}>
                                {stats?.positiveMonthsLogged || 0} active earning months
                                {stats && stats.zeroMonthsLogged > 0 ? ` • ${stats.zeroMonthsLogged} with no earnings` : ""}
                            </div>
                        </div>

                        <div className="metrics-4-tile">
                            <div>
                                <div style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    marginBottom: 6,
                                    gap: 6
                                }}>
                                    <span className="mono tile-title">
                                        AVG / MO (CAREER)
                                    </span>
                                    <TrendingUp size={14} color="var(--accent)" style={{flexShrink: 0}}/>
                                </div>
                                <div className="mono" style={{fontSize: "clamp(13px, 4.2vw, 22px)", fontWeight: 700, color: "var(--accent)", overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.2}}>
                                    {formatCurrency(stats?.avgPerCareerMonth || 0)}<span
                                    style={{fontSize: 12, fontWeight: 400}}>/mo</span>
                                </div>
                            </div>
                            <div className="mono" style={{fontSize: 11, color: "var(--text-tertiary)", marginTop: 6, overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.3}}>
                                across all {stats?.careerMonths || 0} career mos (unlogged & {currencySymbol}0 count as {currencySymbol}0)
                            </div>
                        </div>

                        <div className="metrics-4-tile">
                            <div>
                                <div style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    marginBottom: 6,
                                    gap: 6
                                }}>
                                    <span className="mono tile-title">
                                        BEST MONTH
                                    </span>
                                    <Award size={14} color="#8AA9C9" style={{flexShrink: 0}}/>
                                </div>
                                <div className="mono" style={{fontSize: "clamp(13px, 4.2vw, 22px)", fontWeight: 700, color: "var(--text-primary)", overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.2}}>
                                    {formatCurrency(stats?.highest.total || 0)}
                                </div>
                            </div>
                            <div className="mono" style={{fontSize: 11, color: "var(--text-tertiary)", marginTop: 6, overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.3}}>
                                {stats && stats.highest.total > 0 ? `${MONTHS[stats.highest.month - 1]} ${stats.highest.year} (peak record)` : "—"}
                            </div>
                        </div>

                        <div className="metrics-4-tile">
                            <div>
                                <div style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    marginBottom: 6,
                                    gap: 6
                                }}>
                                    <span className="mono tile-title">
                                        MISSING MONTHS
                                    </span>
                                    <Calendar size={14} color="#C99A5B" style={{flexShrink: 0}}/>
                                </div>
                                <div className="mono" style={{fontSize: "clamp(13px, 4.2vw, 22px)", fontWeight: 700, color: "var(--text-primary)", overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.2}}>
                                    {missingMonthsCount} <span style={{fontSize: 12, fontWeight: 400, color: "var(--text-secondary)"}}>mos unlogged</span>
                                </div>
                            </div>
                            <div style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginTop: 6,
                                flexWrap: "wrap",
                                gap: "4px 8px"
                            }}>
                                <span className="mono" style={{fontSize: 11, color: "var(--text-tertiary)", overflowWrap: "break-word", wordBreak: "break-word", lineHeight: 1.3}}>
                                    {stats?.coveragePct || 0}% coverage ({stats?.monthsLogged || 0} of {stats?.careerMonths || 0} mos)
                                </span>
                                {missingMonthsCount > 0 && (<button
                                        onClick={() => {
                                            setOpenSections(prev => ({...prev, ledger: true}));
                                            setTimeout(() => {
                                                document.getElementById("career-streak-heatmap")?.scrollIntoView({
                                                    behavior: "smooth",
                                                    block: "start"
                                                });
                                            }, 100);
                                        }}
                                        className="mono"
                                        style={{
                                            background: "none",
                                            border: "none",
                                            color: "var(--money)",
                                            fontSize: 11,
                                            cursor: "pointer",
                                            padding: 0,
                                            whiteSpace: "nowrap",
                                            textDecoration: "underline"
                                        }}
                                    >
                                        view gaps &rarr;
                                    </button>)}
                            </div>
                        </div>
                    </div>

                    {/* INTERWEAVED CHARTS: SOURCE PIE & ANNUAL SOURCE MIX */}
                    {stats && stats.sourceBreakdown.length > 0 && (<div style={{
                            background: "var(--surface-2)", border: "1px solid var(--panel-border)", borderRadius: 4, padding: "16px 20px"
                        }}>
                            <div style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: 16,
                                flexWrap: "wrap",
                                gap: 8
                            }}>
                                <div style={{display: "flex", alignItems: "center", gap: 8}}>
                                    <PieIcon size={15} color="var(--money)"/>
                                    <span className="mono" style={{
                                        fontSize: 11.5,
                                        letterSpacing: "0.06em",
                                        color: "var(--text-primary)",
                                        fontWeight: 700
                                    }}>
                                        INCOME STREAM DISTRIBUTION & ARCHITECTURE
                                    </span>
                                </div>
                                <span className="mono" style={{fontSize: 11, color: "var(--text-secondary)"}}>
                                    {stats.allSources.length} distinct income stream{stats.allSources.length === 1 ? "" : "s"}
                                </span>
                            </div>

                            <div className="charts-grid-2">
                                {/* Donut Breakdown */}
                                <div style={{
                                    background: "var(--surface-2)",
                                    border: "1px solid var(--panel-border)",
                                    borderRadius: 4,
                                    padding: 14
                                }}>
                                    <div className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)", marginBottom: 10}}>
                                        LIFETIME REVENUE BREAKDOWN
                                    </div>
                                    <ResponsiveContainer width="100%" height={220}>
                                        <PieChart>
                                            <Pie
                                                data={stats.sourceBreakdown}
                                                dataKey="value"
                                                nameKey="name"
                                                cx="50%"
                                                cy="50%"
                                                innerRadius={48}
                                                outerRadius={75}
                                                paddingAngle={3}
                                            >
                                                {stats.sourceBreakdown.map((_, i) => (
                                                    <Cell key={i} fill={PALETTE[i % PALETTE.length]}/>))}
                                            </Pie>
                                            <Tooltip
                                                contentStyle={{
                                                    background: "var(--surface-2)",
                                                    border: "1px solid var(--panel-border)",
                                                    borderRadius: 4,
                                                    fontSize: 11.5
                                                }}
                                                formatter={(val: any) => [formatCurrency(Number(val)), "Earnings"]}
                                            />
                                        </PieChart>
                                    </ResponsiveContainer>
                                    <div style={{
                                        display: "flex",
                                        flexWrap: "wrap",
                                        gap: 8,
                                        justifyContent: "center",
                                        marginTop: 8
                                    }}>
                                        {stats.sourceBreakdown.map((s, i) => (<div key={s.name} style={{
                                                display: "flex",
                                                alignItems: "center",
                                                gap: 5,
                                                fontSize: 11
                                            }}>
                                                <span style={{
                                                    width: 8,
                                                    height: 8,
                                                    borderRadius: 2,
                                                    background: PALETTE[i % PALETTE.length]
                                                }}></span>
                                                <span style={{color: "var(--text-secondary)"}}>{s.name} ({s.pct.toFixed(0)}%)</span>
                                            </div>))}
                                    </div>
                                </div>

                                {/* Stacked Bar Chart by Year */}
                                <div style={{
                                    background: "var(--surface-2)",
                                    border: "1px solid var(--panel-border)",
                                    borderRadius: 4,
                                    padding: 14
                                }}>
                                    <div className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)", marginBottom: 10}}>
                                        SOURCE EVOLUTION BY YEAR
                                    </div>
                                    <ResponsiveContainer width="100%" height={220}>
                                        <BarChart data={stats.stackedByYear}>
                                            <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-2)" vertical={false}/>
                                            <XAxis dataKey="year" stroke="var(--text-tertiary)" tick={{fontSize: 10}}/>
                                            <YAxis stroke="var(--text-tertiary)" tick={{fontSize: 10}}
                                                   tickFormatter={v => `${Math.round(v / 1000)}k`}/>
                                            <Tooltip
                                                contentStyle={{
                                                    background: "var(--surface-2)",
                                                    border: "1px solid var(--panel-border)",
                                                    borderRadius: 4,
                                                    fontSize: 11.5
                                                }}
                                                formatter={(val: any, name: any) => [formatCurrency(Number(val)), String(name)]}
                                            />
                                            {stats.allSources.map((source, i) => (
                                                <Bar key={source} dataKey={source} stackId="a"
                                                     fill={PALETTE[i % PALETTE.length]}/>))}
                                        </BarChart>
                                    </ResponsiveContainer>
                                    <div style={{
                                        display: "flex",
                                        flexWrap: "wrap",
                                        gap: 8,
                                        justifyContent: "center",
                                        marginTop: 8
                                    }}>
                                        {stats.allSources.map((source, i) => (<div key={source} style={{
                                                display: "flex",
                                                alignItems: "center",
                                                gap: 5,
                                                fontSize: 11
                                            }}>
                                                <span style={{
                                                    width: 8,
                                                    height: 8,
                                                    borderRadius: 2,
                                                    background: PALETTE[i % PALETTE.length]
                                                }}></span>
                                                <span style={{color: "var(--text-secondary)"}}>{source}</span>
                                            </div>))}
                                    </div>
                                </div>
                            </div>
                        </div>)}
                </AccordionSection>

                {/* 3. SECTION: TARGETS & GOALS COMMAND CENTER */}
                <AccordionSection
                    id="coins-targets-command"
                    isOpen={openSections.targets}
                    onToggle={() => toggleSection("targets")}
                    icon={<Target size={16} color="var(--accent)"/>}
                    title="TARGETS & GOALS COMMAND CENTER"
                    badge={<span className="mono tag-chip" style={{
                        background: currentYearPctMet >= 100 ? "#7FA87A22" : "var(--panel-border)",
                        color: currentYearPctMet >= 100 ? "var(--accent)" : "var(--text-secondary)"
                    }}>
                            {currentYearTargetMonthly > 0 ? `${CURRENT_YEAR}: ${formatCurrency(currentYearTargetMonthly)}/mo (${currentYearPctMet.toFixed(0)}% met)` : `Set ${CURRENT_YEAR} Target`}
                        </span>}
                >
                    {/* Command Tabs */}
                    <div className="command-tabs-bar">
                        <button
                            type="button"
                            onClick={() => setTargetActiveTab("yearly")}
                            className={`mono nav-pill ${targetActiveTab === "yearly" ? "active" : ""}`}
                        >
                            Yearly Targets & Run-Rate
                        </button>
                        <button
                            type="button"
                            onClick={() => setTargetActiveTab("wallet")}
                            className={`mono nav-pill ${targetActiveTab === "wallet" ? "active" : ""}`}
                        >
                            Wallet Goals Funding
                        </button>
                        <button
                            type="button"
                            onClick={() => setTargetActiveTab("career")}
                            className={`mono nav-pill ${targetActiveTab === "career" ? "active" : ""}`}
                        >
                            Career Average Target
                        </button>
                    </div>

                    {/* TAB 1: YEARLY TARGETS & RUN-RATE */}
                    {targetActiveTab === "yearly" && (<div>
                            {/* Current Year Target Hero Card */}
                            <div style={{
                                background: "var(--surface-2)",
                                border: "1px solid var(--panel-border)",
                                borderRadius: 4,
                                padding: "16px 18px",
                                marginBottom: 18
                            }}>
                                <div style={{
                                    display: "flex",
                                    justifyContent: "space-between",
                                    alignItems: "center",
                                    marginBottom: 12,
                                    flexWrap: "wrap",
                                    gap: 10
                                }}>
                                    <div>
                                        <span style={{fontSize: 14, fontWeight: 700, color: "var(--text-primary)"}}>
                                            {CURRENT_YEAR} ANNUAL TARGET
                                        </span>
                                        {currentYearTargetMonthly > 0 && (<span className="mono" style={{
                                                fontSize: 12,
                                                color: "var(--text-secondary)",
                                                marginLeft: 8
                                            }}>
                                                ({formatCurrency(currentYearTargetMonthly)}/mo &times; 12 = {formatCurrency(currentYearTargetAnnual)})
                                            </span>)}
                                    </div>
                                    <div style={{display: "flex", alignItems: "center", gap: 8}}>
                                        <span className="mono"
                                              style={{fontSize: 11, color: "var(--text-secondary)"}}>Target / mo:</span>
                                        <div style={{display: "flex", alignItems: "center", width: 140}}>
                                            <input
                                                type="number"
                                                min="0"
                                                step="any"
                                                placeholder={`${currencySymbol} / mo`}
                                                id="coins-target-current-year"
                                                aria-label={`${CURRENT_YEAR} target per month`}
                                                value={coinsTargets[String(CURRENT_YEAR)] ?? ""}
                                                onChange={e => {
                                                    const val = e.target.value === "" ? 0 : Number(e.target.value);
                                                    void persistTargets({...coinsTargets, [String(CURRENT_YEAR)]: val});
                                                }}
                                                style={{fontSize: 12.5, padding: "5px 8px"}}
                                            />
                                        </div>
                                    </div>
                                </div>

                                {currentYearTargetMonthly > 0 ? (<>
                                        <div style={{marginBottom: 10}}>
                                            <div style={{
                                                display: "flex",
                                                justifyContent: "space-between",
                                                fontSize: 11.5,
                                                marginBottom: 5
                                            }} className="mono">
                                                <span style={{color: "var(--text-secondary)"}}>Earned so far: <strong
                                                    style={{color: "var(--text-primary)"}}>{formatCurrency(currentYearEarned)}</strong></span>
                                                <span style={{
                                                    color: currentYearPctMet >= 100 ? "var(--accent)" : "var(--money)",
                                                    fontWeight: 600
                                                }}>
                                                    {currentYearPctMet.toFixed(1)}% of {formatCurrency(currentYearTargetAnnual)}
                                                </span>
                                            </div>
                                            <div style={{
                                                height: 7,
                                                background: "var(--surface-2)",
                                                borderRadius: 3,
                                                overflow: "hidden"
                                            }}>
                                                <div style={{
                                                    width: `${Math.min(100, currentYearPctMet)}%`,
                                                    height: "100%",
                                                    background: currentYearPctMet >= 100 ? "var(--accent)" : "var(--money)",
                                                    transition: "width 0.3s ease"
                                                }}/>
                                            </div>
                                        </div>

                                        <div className="target-kpi-grid">
                                            <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                                <div className="mono"
                                                     style={{fontSize: 10, color: "var(--text-secondary)"}}>RUN-RATE
                                                </div>
                                                <div className="mono" style={{
                                                    fontSize: 14,
                                                    fontWeight: 600,
                                                    color: "var(--text-primary)",
                                                    marginTop: 2
                                                }}>
                                                    {formatCurrency(Math.round(currentYearEarned / Math.max(1, CURRENT_MONTH)))}/mo
                                                </div>
                                            </div>
                                            <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                                <div className="mono" style={{fontSize: 10, color: "var(--text-secondary)"}}>TARGET
                                                    NEEDED
                                                </div>
                                                <div className="mono" style={{
                                                    fontSize: 14,
                                                    fontWeight: 600,
                                                    color: "var(--money)",
                                                    marginTop: 2
                                                }}>
                                                    {formatCurrency(currentYearTargetMonthly)}/mo
                                                </div>
                                            </div>
                                            <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                                <div className="mono" style={{fontSize: 10, color: "var(--text-secondary)"}}>REMAINING
                                                    PACE
                                                </div>
                                                <div className="mono" style={{
                                                    fontSize: 14,
                                                    fontWeight: 600,
                                                    color: currentYearEarned >= currentYearTargetAnnual ? "var(--accent)" : "var(--money)",
                                                    marginTop: 2
                                                }}>
                                                    {currentYearEarned >= currentYearTargetAnnual ? "Target Achieved!" : formatCurrency(Math.round((currentYearTargetAnnual - currentYearEarned) / Math.max(1, 12 - CURRENT_MONTH))) + "/mo"}
                                                </div>
                                            </div>
                                            <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                                <div className="mono" style={{fontSize: 10, color: "var(--text-secondary)"}}>YEAR-END
                                                    PROJECTED
                                                </div>
                                                <div className="mono" style={{
                                                    fontSize: 14,
                                                    fontWeight: 600,
                                                    color: "var(--text-primary)",
                                                    marginTop: 2
                                                }}>
                                                    {formatCurrency(Math.round((currentYearEarned / Math.max(1, CURRENT_MONTH)) * 12))}
                                                </div>
                                            </div>
                                        </div>
                                    </>) : (<div style={{color: "var(--text-secondary)", fontSize: 12.5}}>
                                        Set a monthly target for {CURRENT_YEAR} above to track your annual progress bar
                                        and monthly pacing.
                                    </div>)}
                            </div>

                            {/* Collapsible Past/Future Target Years */}
                            <div style={{marginBottom: 18}}>
                                <button
                                    onClick={() => setShowAllTargetYears(s => !s)}
                                    className="mono"
                                    style={{
                                        background: "transparent",
                                        border: "none",
                                        color: "var(--money)",
                                        fontSize: 12,
                                        cursor: "pointer",
                                        display: "flex",
                                        alignItems: "center",
                                        gap: 5,
                                        padding: 0
                                    }}
                                >
                                    <Target
                                        size={13}/> {showAllTargetYears ? "Hide past / future target years" : "Set targets for past or future years..."}
                                </button>

                                {showAllTargetYears && (<div style={{
                                        display: "grid",
                                        gridTemplateColumns: "repeat(auto-fill, minmax(170px, 1fr))",
                                        gap: 10,
                                        marginTop: 12,
                                        background: "var(--surface-2)",
                                        border: "1px solid var(--panel-border)",
                                        borderRadius: 4,
                                        padding: 14
                                    }}>
                                        {YEARS.map(y => (<div key={y} style={{
                                                display: "flex",
                                                alignItems: "center",
                                                justifyContent: "space-between",
                                                gap: 8
                                            }}>
                                                <span className="mono" style={{
                                                    fontSize: 12,
                                                    color: y === CURRENT_YEAR ? "var(--money)" : "var(--text-secondary)"
                                                }}>
                                                    {y}:
                                                </span>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="any"
                                                    placeholder="—"
                                                    value={coinsTargets[String(y)] ?? ""}
                                                    onChange={e => {
                                                        const val = e.target.value === "" ? 0 : Number(e.target.value);
                                                        void persistTargets({...coinsTargets, [String(y)]: val});
                                                    }}
                                                    style={{fontSize: 11.5, padding: "4px 8px", width: 95}}
                                                />
                                            </div>))}
                                    </div>)}
                            </div>
                        </div>)}

                    {/* TAB 2: WALLET GOALS FUNDING CALCULATOR (MULTISELECT, EDITABLE TARGET & DEADLINE, ZERO PAST RATE ACCOUNT) */}
                    {targetActiveTab === "wallet" && (<div style={{
                            background: "var(--surface-2)",
                            border: "1px solid var(--panel-border)",
                            borderRadius: 4,
                            padding: "16px 18px",
                            marginBottom: 18
                        }}>
                            <div style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: 14,
                                flexWrap: "wrap",
                                gap: 10
                            }}>
                                <div style={{display: "flex", alignItems: "center", gap: 8}}>
                                    <Wallet size={16} color="var(--money)"/>
                                    <span style={{fontSize: 14, fontWeight: 700, color: "var(--text-primary)"}}>
                                        WALLET GOALS FUNDING CALCULATOR
                                    </span>
                                </div>
                                <div style={{display: "flex", alignItems: "center", gap: 8}}>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedGoalIds(new Set(pendingWalletGoals.map(g => g.id)))}
                                        className="mono row-btn"
                                        style={{fontSize: 11, color: "var(--money)"}}
                                    >
                                        Select All
                                    </button>
                                    <span style={{color: "var(--panel-border)"}}>•</span>
                                    <button
                                        type="button"
                                        onClick={() => setSelectedGoalIds(new Set())}
                                        className="mono row-btn"
                                        style={{fontSize: 11, color: "var(--text-secondary)"}}
                                    >
                                        Clear All
                                    </button>
                                </div>
                            </div>

                            {/* Goal Multiselect Checklist */}
                            <div style={{
                                background: "var(--surface-2)",
                                border: "1px solid var(--panel-border)",
                                borderRadius: 4,
                                padding: "12px 14px",
                                marginBottom: 16
                            }}>
                                <div className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)", marginBottom: 10}}>
                                    GOAL SCOPE ({selectedGoalIds.size} of {pendingWalletGoals.length} selected):
                                </div>
                                {pendingWalletGoals.length === 0 ? (<div style={{color: "var(--text-tertiary)", fontSize: 12.5}}>
                                        No pending wallet goals found. You can enter a custom target amount below.
                                    </div>) : (<div style={{display: "flex", flexWrap: "wrap", gap: 8}}>
                                        {pendingWalletGoals.map((g: any) => {
                                            const isSelected = selectedGoalIds.has(g.id);
                                            return (<label
                                                    key={g.id}
                                                    style={{
                                                        display: "inline-flex",
                                                        alignItems: "center",
                                                        gap: 8,
                                                        padding: "6px 12px",
                                                        borderRadius: 3,
                                                        background: isSelected ? "var(--surface-2)" : "transparent",
                                                        border: `1px solid ${isSelected ? "var(--money)" : "var(--panel-border)"}`,
                                                        cursor: "pointer",
                                                        userSelect: "none"
                                                    }}
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={isSelected}
                                                        onChange={() => {
                                                            setSelectedGoalIds(prev => {
                                                                const next = new Set(prev);
                                                                if (next.has(g.id)) next.delete(g.id); else next.add(g.id);
                                                                return next;
                                                            });
                                                        }}
                                                        style={{margin: 0, width: "auto", cursor: "pointer"}}
                                                    />
                                                    <span style={{
                                                        fontSize: 12.5,
                                                        color: isSelected ? "var(--text-primary)" : "var(--text-secondary)",
                                                        fontWeight: isSelected ? 600 : 400
                                                    }}>
                                                        {g.name || g.text || "Goal"}
                                                    </span>
                                                    <span className="mono" style={{
                                                        fontSize: 11.5,
                                                        color: isSelected ? "var(--money)" : "var(--text-tertiary)",
                                                        fontWeight: 600
                                                    }}>
                                                        {formatCurrency(Number(g.cost || 0))}
                                                    </span>
                                                </label>);
                                        })}
                                    </div>)}
                            </div>

                            {/* Direct Target Amount & Direct Target Deadline Controls */}
                            <div style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 280px), 1fr))",
                                gap: 14,
                                marginBottom: 16
                            }}>
                                <div style={{
                                    background: "var(--surface-2)",
                                    border: "1px solid var(--panel-border)",
                                    borderRadius: 4,
                                    padding: "12px 14px"
                                }}>
                                    <div style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        marginBottom: 6
                                    }}>
                                        <Label>Target Amount ({currencySymbol}) — Directly Editable</Label>
                                        {customTargetAmount !== "" && (<button
                                                type="button"
                                                onClick={() => setCustomTargetAmount("")}
                                                className="mono"
                                                style={{
                                                    background: "none",
                                                    border: "none",
                                                    color: "var(--money)",
                                                    fontSize: 10.5,
                                                    cursor: "pointer",
                                                    padding: 0
                                                }}
                                            >
                                                Reset to selected ({formatCurrency(selectedGoalsSum)})
                                            </button>)}
                                    </div>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        placeholder="0"
                                        value={customTargetAmount !== "" ? customTargetAmount : (selectedGoalsSum > 0 ? selectedGoalsSum : "")}
                                        onChange={e => setCustomTargetAmount(e.target.value)}
                                        style={{fontSize: 14, fontWeight: 700, color: "var(--money)"}}
                                    />
                                    <div className="mono" style={{fontSize: 10.5, color: "var(--text-tertiary)", marginTop: 5}}>
                                        Selected goals sum: {formatCurrency(selectedGoalsSum)}
                                    </div>
                                </div>

                                <div style={{
                                    background: "var(--surface-2)",
                                    border: "1px solid var(--panel-border)",
                                    borderRadius: 4,
                                    padding: "12px 14px"
                                }}>
                                    <div style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        marginBottom: 6
                                    }}>
                                        <Label>Target Deadline — Directly Editable</Label>
                                        <span className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)"}}>
                                            {walletFundingCalc.daysRemaining} days from today
                                        </span>
                                    </div>
                                    <input
                                        type="date"
                                        value={targetDeadline}
                                        min={TODAY_STR}
                                        onChange={e => setTargetDeadline(e.target.value)}
                                        style={{fontSize: 12.5, color: "var(--text-primary)"}}
                                    />
                                    {/* Quick Deadline Pills */}
                                    <div style={{display: "flex", gap: 5, marginTop: 7, flexWrap: "wrap"}}>
                                        <button type="button" onClick={() => setTargetDeadline(addMonthsToToday(3))}
                                                className="mono tag-chip" style={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            color: "var(--text-secondary)",
                                            cursor: "pointer"
                                        }}>+3 Mo
                                        </button>
                                        <button type="button" onClick={() => setTargetDeadline(addMonthsToToday(6))}
                                                className="mono tag-chip" style={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            color: "var(--text-secondary)",
                                            cursor: "pointer"
                                        }}>+6 Mo
                                        </button>
                                        <button type="button" onClick={() => setTargetDeadline(`${CURRENT_YEAR}-12-31`)}
                                                className="mono tag-chip" style={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            color: "var(--text-secondary)",
                                            cursor: "pointer"
                                        }}>End of {CURRENT_YEAR}</button>
                                        <button type="button" onClick={() => setTargetDeadline(addMonthsToToday(12))}
                                                className="mono tag-chip" style={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            color: "var(--text-secondary)",
                                            cursor: "pointer"
                                        }}>+1 Year
                                        </button>
                                        <button type="button" onClick={() => setTargetDeadline(addMonthsToToday(24))}
                                                className="mono tag-chip" style={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            color: "var(--text-secondary)",
                                            cursor: "pointer"
                                        }}>+2 Years
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* The 4 Pure Forward-Looking Calculation Cards */}
                            {walletFundingCalc.error ? (
                                <div style={{color: "var(--text-secondary)", fontSize: 13, padding: "12px 0"}}>
                                    {walletFundingCalc.error}
                                </div>) : (<div>
                                    <div className="target-kpi-grid">
                                        <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                            <div className="mono" style={{fontSize: 10, color: "var(--text-secondary)"}}>TARGET
                                                SCOPE
                                            </div>
                                            <div className="mono" style={{
                                                fontSize: 15,
                                                fontWeight: 700,
                                                color: "var(--text-primary)",
                                                marginTop: 2
                                            }}>
                                                {formatCurrency(walletFundingCalc.targetAmount)}
                                            </div>
                                            <div className="mono"
                                                 style={{fontSize: 10.5, color: "var(--text-tertiary)", marginTop: 2}}>
                                                across {selectedGoalIds.size} selected
                                                goal{selectedGoalIds.size === 1 ? "" : "s"}
                                            </div>
                                        </div>

                                        <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                            <div className="mono" style={{fontSize: 10, color: "var(--text-secondary)"}}>TIME
                                                HORIZON
                                            </div>
                                            <div className="mono" style={{
                                                fontSize: 15,
                                                fontWeight: 700,
                                                color: "#8AA9C9",
                                                marginTop: 2
                                            }}>
                                                {walletFundingCalc.daysRemaining} days
                                            </div>
                                            <div className="mono"
                                                 style={{fontSize: 10.5, color: "var(--text-tertiary)", marginTop: 2}}>
                                                by {walletFundingCalc.targetDateFormatted}
                                            </div>
                                        </div>

                                        <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                            <div className="mono" style={{fontSize: 10, color: "var(--text-secondary)"}}>NEEDED /
                                                MONTH
                                            </div>
                                            <div className="mono" style={{
                                                fontSize: 15,
                                                fontWeight: 700,
                                                color: "var(--money)",
                                                marginTop: 2
                                            }}>
                                                {formatCurrency(walletFundingCalc.neededPerMonth)}<span
                                                style={{fontSize: 11, fontWeight: 400}}>/mo</span>
                                            </div>
                                            <div className="mono"
                                                 style={{fontSize: 10.5, color: "var(--text-tertiary)", marginTop: 2}}>
                                                over {walletFundingCalc.monthsRemaining.toFixed(1)} months
                                            </div>
                                        </div>

                                        <div style={{background: "var(--surface-2)", padding: "10px 12px", borderRadius: 3}}>
                                            <div className="mono" style={{fontSize: 10, color: "var(--text-secondary)"}}>NEEDED / DAY
                                                FROM TODAY
                                            </div>
                                            <div className="mono" style={{
                                                fontSize: 15,
                                                fontWeight: 700,
                                                color: "var(--accent)",
                                                marginTop: 2
                                            }}>
                                                {formatCurrency(walletFundingCalc.neededPerDay)}<span
                                                style={{fontSize: 11, fontWeight: 400}}>/day</span>
                                            </div>
                                            <div className="mono"
                                                 style={{fontSize: 10.5, color: "var(--text-tertiary)", marginTop: 2}}>
                                                daily funding required
                                            </div>
                                        </div>
                                    </div>
                                </div>)}
                        </div>)}

                    {/* TAB 3: CAREER AVERAGE TARGET CALCULATOR */}
                    {targetActiveTab === "career" && (<div style={{
                            background: "var(--surface-2)",
                            border: "1px solid var(--panel-border)",
                            borderRadius: 4,
                            padding: "16px 18px",
                            marginBottom: 18
                        }}>
                            <div style={{fontSize: 14, fontWeight: 700, color: "var(--text-primary)", marginBottom: 8}}>
                                CAREER AVERAGE TARGET CALCULATOR
                            </div>
                            <div style={{fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.5, marginBottom: 14}}>
                                Your current lifetime career average is <strong
                                style={{color: "var(--money)"}}>{formatCurrency(stats?.avgPerCareerMonth || 0)}/mo</strong> across
                                all {stats?.careerMonths || 0} elapsed career months since Jan 2015.
                            </div>
                            <div style={{display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap"}}>
                                <div style={{flex: 1, minWidth: 200}}>
                                    <Label>Desired Lifetime Career Average ({currencySymbol}/mo)</Label>
                                    <input
                                        type="number"
                                        min="0"
                                        placeholder="e.g. 50000"
                                        value={calcTarget}
                                        onChange={e => setCalcTarget(e.target.value)}
                                    />
                                </div>
                                {parseFloat(calcTarget) > 0 && stats && (<div
                                        style={{flex: 2, background: "var(--surface-2)", padding: "10px 14px", borderRadius: 3}}>
                                        <div className="mono" style={{fontSize: 11, color: "var(--text-secondary)"}}>REQUIRED LIFETIME
                                            ACCUMULATION
                                        </div>
                                        <div className="mono"
                                             style={{fontSize: 16, fontWeight: 700, color: "var(--text-primary)", marginTop: 2}}>
                                            {formatCurrency(parseFloat(calcTarget) * stats.careerMonths)}
                                        </div>
                                        <div style={{fontSize: 11.5, color: "var(--text-secondary)", marginTop: 4}}>
                                            Current
                                            gap: {formatCurrency(Math.max(0, (parseFloat(calcTarget) * stats.careerMonths) - stats.total))}
                                        </div>
                                    </div>)}
                            </div>
                        </div>)}

                    {/* INTERWEAVED CHARTS: TARGET VS ACTUAL BENCHMARK & CUMULATIVE TRAJECTORY */}
                    <div className="charts-grid-2">
                        {/* Target Benchmark Chart */}
                        <div style={{background: "var(--surface-2)", border: "1px solid var(--panel-border)", borderRadius: 4, padding: 14}}>
                            <div style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: 10
                            }}>
                                <div className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)"}}>
                                    YEARLY EARNINGS VS TARGET BENCHMARK
                                </div>
                                <div style={{display: "flex", gap: 4}}>
                                    {(["annual", "monthly"] as const).map(m => (<button
                                            key={m}
                                            onClick={() => setYearlyChartMode(m)}
                                            className="mono"
                                            style={{
                                                background: yearlyChartMode === m ? "var(--panel-border)" : "transparent",
                                                color: yearlyChartMode === m ? "var(--text-primary)" : "var(--text-secondary)",
                                                border: "none",
                                                padding: "3px 7px",
                                                borderRadius: 2,
                                                fontSize: 10,
                                                cursor: "pointer"
                                            }}
                                        >
                                            {m === "annual" ? "Annual" : "Monthly Pace"}
                                        </button>))}
                                </div>
                            </div>
                            <ResponsiveContainer width="100%" height={220}>
                                <ComposedChart data={targetComparisonData}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-2)" vertical={false}/>
                                    <XAxis dataKey="year" stroke="var(--text-tertiary)" tick={{fontSize: 10}}/>
                                    <YAxis stroke="var(--text-tertiary)" tick={{fontSize: 10}}
                                           tickFormatter={v => `${Math.round(v / 1000)}k`}/>
                                    <Tooltip
                                        contentStyle={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            borderRadius: 4,
                                            fontSize: 11.5
                                        }}
                                        formatter={(val: any, name: any) => [formatCurrency(Number(val)), name === "actual" ? "Actual Earned" : "Target Benchmark"]}
                                    />
                                    <Bar dataKey="actual" fill="var(--money)" radius={[2, 2, 0, 0]}/>
                                    <Line type="stepAfter" dataKey="target" stroke="#8AA9C9" strokeWidth={2}
                                          strokeDasharray="4 4" dot={{r: 3, fill: "#8AA9C9"}}/>
                                </ComposedChart>
                            </ResponsiveContainer>
                            <div className="mono"
                                 style={{fontSize: 10, color: "var(--text-secondary)", textAlign: "center", marginTop: 6}}>
                                Dashed line = Target Benchmark • Yellow bars = Actual Earned
                            </div>
                        </div>

                        {/* Cumulative Lifetime Trajectory Curve */}
                        <div style={{background: "var(--surface-2)", border: "1px solid var(--panel-border)", borderRadius: 4, padding: 14}}>
                            <div className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)", marginBottom: 10}}>
                                CUMULATIVE LIFETIME WEALTH TRAJECTORY
                            </div>
                            <ResponsiveContainer width="100%" height={220}>
                                <AreaChart data={stats?.cumulative || []}>
                                    <defs>
                                        <linearGradient id="wealthGrad" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="var(--money)" stopOpacity={0.4}/>
                                            <stop offset="95%" stopColor="var(--money)" stopOpacity={0.0}/>
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-2)" vertical={false}/>
                                    <XAxis dataKey="label" stroke="var(--text-tertiary)" tick={{fontSize: 10}} minTickGap={30}/>
                                    <YAxis stroke="var(--text-tertiary)" tick={{fontSize: 10}}
                                           tickFormatter={v => `${Math.round(v / 1000)}k`}/>
                                    <Tooltip
                                        contentStyle={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            borderRadius: 4,
                                            fontSize: 11.5
                                        }}
                                        formatter={(val: any) => [formatCurrency(Number(val)), "Cumulative Total"]}
                                    />
                                    <Area type="monotone" dataKey="cumulative" stroke="var(--money)" strokeWidth={2}
                                          fill="url(#wealthGrad)"/>
                                </AreaChart>
                            </ResponsiveContainer>
                            <div className="mono"
                                 style={{fontSize: 10, color: "var(--text-secondary)", textAlign: "center", marginTop: 6}}>
                                Total wealth curve accumulated over career timeline
                            </div>
                        </div>
                    </div>
                </AccordionSection>

                {/* 4. SECTION: EARNINGS LEDGER & CAREER TIMELINE */}
                <AccordionSection
                    id="coins-ledger-timeline"
                    isOpen={openSections.ledger}
                    onToggle={() => toggleSection("ledger")}
                    icon={<Calendar size={16} color="#8AA9C9"/>}
                    title="EARNINGS LEDGER & CAREER TIMELINE"
                    badge={<span className="mono tag-chip" style={{background: "var(--panel-border)", color: "var(--text-secondary)"}}>
                            {visibleEntries.length} entries • {missingMonthsCount} unlogged
                        </span>}
                >
                    {/* GITHUB-STYLE CAREER STREAK HEATMAP */}
                    <div id="career-streak-heatmap" style={{
                        background: "var(--surface-2)",
                        border: "1px solid var(--panel-border)",
                        borderRadius: 4,
                        padding: "16px 20px",
                        marginBottom: 20
                    }}>
                        <div style={{
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            marginBottom: 14,
                            flexWrap: "wrap",
                            gap: 10
                        }}>
                            <div style={{display: "flex", alignItems: "center", gap: 8}}>
                                <Flame size={15} color="var(--money)"/>
                                <span className="mono" style={{
                                    fontSize: 12,
                                    fontWeight: 700,
                                    letterSpacing: "0.06em",
                                    color: "var(--text-primary)"
                                }}>
                                    CAREER TIMELINE & LOGGED MONTHS ({stats?.monthsLogged || 0} of {stats?.careerMonths || 0} logged{stats && stats.zeroMonthsLogged > 0 ? ` • ${stats.positiveMonthsLogged} with earnings, ${stats.zeroMonthsLogged} with none` : ""})
                                </span>
                            </div>
                            <div style={{display: "flex", alignItems: "center", gap: "6px 14px", flexWrap: "wrap", fontSize: 11}}
                                 className="mono">
                                <span style={{display: "flex", alignItems: "center", gap: 5, color: "var(--text-secondary)"}}>
                                    <span style={{width: 9, height: 9, background: "var(--money)", borderRadius: 2}}></span> logged (&gt;{currencySymbol}0)
                                </span>
                                <span style={{display: "flex", alignItems: "center", gap: 5, color: "var(--text-secondary)"}}>
                                    <span style={{
                                        width: 9,
                                        height: 9,
                                        background: "#78350F",
                                        border: "1px solid var(--money)",
                                        borderRadius: 2
                                    }}></span> logged (no earnings)
                                </span>
                                <span style={{display: "flex", alignItems: "center", gap: 5, color: "var(--text-secondary)"}}>
                                    <span style={{
                                        width: 9,
                                        height: 9,
                                        background: "var(--surface-2)",
                                        border: "1px solid var(--panel-border)",
                                        borderRadius: 2
                                    }}></span> unlogged
                                </span>
                            </div>
                        </div>

                        {/* Heatmap Grid */}
                        <div tabIndex={0} role="region" aria-label="Earnings by month, scrolls sideways" style={{overflowX: "auto", WebkitOverflowScrolling: "touch", paddingBottom: 6}}>
                            <div style={{display: "flex", flexDirection: "column", gap: 4, minWidth: 320}}>
                                {YEARS.filter(y => y <= (dynamicTimeline[dynamicTimeline.length - 1]?.year || CURRENT_YEAR)).map(y => (
                                    <div key={y} style={{display: "flex", alignItems: "center", gap: 6}}>
                                        <span className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)", width: 34}}>
                                            {y}
                                        </span>
                                        <div style={{display: "flex", gap: 4}}>
                                            {MONTHS.map((m, idx) => {
                                                const mm = idx + 1;
                                                const isPastOrPresent = y < CURRENT_YEAR || (y === CURRENT_YEAR && mm <= CURRENT_MONTH) || dynamicTimeline.some(d => d.year === y && d.month === mm);
                                                const k = monthKey(y, mm);
                                                const isPositive = stats?.positiveMonthSet.has(k);
                                                const isZeroLogged = stats?.zeroMonthSet.has(k);
                                                const monthData = stats?.byMonthMap?.[k];

                                                const cellBg = isPositive ? "var(--money)" : isZeroLogged ? "#78350F" : (isPastOrPresent ? "var(--surface-2)" : "transparent");

                                                const cellBorder = isPositive ? "1px solid #E0B838" : isZeroLogged ? "1px solid var(--money)" : (isPastOrPresent ? "1px solid var(--panel-border)" : "1px dashed var(--surface-2)");

                                                const cellTitle = isPositive ? `${m} ${y}: Logged ${formatCurrency(monthData?.total || 0)} (${monthData?.sources.join(", ") || "Income"})` : isZeroLogged ? `${m} ${y}: Logged ${formatCurrency(0)} (Broke / Zero Income - ${monthData?.sources.join(", ") || "Nil"})` : (isPastOrPresent ? `${m} ${y}: Unlogged (Missing record)` : `${m} ${y}: Future`);

                                                return (<div
                                                        key={mm}
                                                        title={cellTitle}
                                                        onClick={() => setSheetKey(k)}
                                                        style={{
                                                            width: 14,
                                                            height: 14,
                                                            borderRadius: 2,
                                                            background: cellBg,
                                                            border: cellBorder,
                                                            cursor: "pointer",
                                                            transition: "transform 0.1s ease"
                                                        }}
                                                    />);
                                            })}
                                        </div>
                                    </div>))}
                            </div>
                        </div>

                        {/* Missing Spans with 1-Click Backfill */}
                        {stats && stats.missingRanges.length > 0 && (
                            <div style={{marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--panel-border)"}}>
                                <div className="mono" style={{fontSize: 11, color: "var(--text-secondary)", marginBottom: 8}}>
                                    UNLOGGED RANGES (CLICK TO AUTOFİLL FORM):
                                </div>
                                <div style={{display: "flex", flexWrap: "wrap", gap: 8}}>
                                    {stats.missingRanges.slice(0, 5).map((r, i) => (<div
                                            key={i}
                                            style={{
                                                background: "var(--surface-2)",
                                                border: "1px solid var(--panel-border)",
                                                borderRadius: 3,
                                                padding: "4px 8px",
                                                display: "flex",
                                                alignItems: "center",
                                                gap: 8,
                                                fontSize: 11,
                                                flexWrap: "wrap"
                                            }}
                                            className="mono"
                                        >
                                            <span style={{color: "var(--text-primary)"}}>
                                                {MONTHS[r.startMonth - 1]} {r.startYear} &ndash; {MONTHS[r.endMonth - 1]} {r.endYear}
                                            </span>
                                            <span style={{color: "var(--text-secondary)"}}>({r.count} mos)</span>
                                            <button
                                                onClick={() => handleFillMissingRange(r)}
                                                className="tag-chip"
                                                style={{
                                                    background: "var(--panel-border)",
                                                    color: "var(--money)",
                                                    border: "none",
                                                    cursor: "pointer"
                                                }}
                                            >
                                                Fill
                                            </button>
                                        </div>))}
                                </div>
                            </div>)}
                    </div>

                    {/* INTERWEAVED CHARTS: MONTHLY TRENDLINE & YOY GROWTH */}
                    <div className="charts-grid-2" style={{marginBottom: 20}}>
                        {/* Month by month trend */}
                        <div style={{background: "var(--surface-2)", border: "1px solid var(--panel-border)", borderRadius: 4, padding: 14}}>
                            <div className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)", marginBottom: 10}}>
                                HISTORICAL MONTH-BY-MONTH TREND
                            </div>
                            <ResponsiveContainer width="100%" height={200}>
                                <LineChart data={stats?.trendLine || []}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-2)" vertical={false}/>
                                    <XAxis dataKey="label" stroke="var(--text-tertiary)" tick={{fontSize: 9}} minTickGap={25}/>
                                    <YAxis stroke="var(--text-tertiary)" tick={{fontSize: 10}}
                                           tickFormatter={v => `${Math.round(v / 1000)}k`}/>
                                    <Tooltip
                                        contentStyle={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            borderRadius: 4,
                                            fontSize: 11.5
                                        }}
                                        formatter={(val: any) => [formatCurrency(Number(val)), "Monthly Total"]}
                                    />
                                    <Line type="monotone" dataKey="total" stroke="var(--accent)" strokeWidth={2} dot={false}/>
                                </LineChart>
                            </ResponsiveContainer>
                        </div>

                        {/* YoY Growth % */}
                        <div style={{background: "var(--surface-2)", border: "1px solid var(--panel-border)", borderRadius: 4, padding: 14}}>
                            <div className="mono" style={{fontSize: 10.5, color: "var(--text-secondary)", marginBottom: 10}}>
                                YEAR-OVER-YEAR REVENUE GROWTH (%)
                            </div>
                            <ResponsiveContainer width="100%" height={200}>
                                <BarChart data={stats?.yoyGrowth || []}>
                                    <CartesianGrid strokeDasharray="3 3" stroke="var(--surface-2)" vertical={false}/>
                                    <XAxis dataKey="year" stroke="var(--text-tertiary)" tick={{fontSize: 10}}/>
                                    <YAxis stroke="var(--text-tertiary)" tick={{fontSize: 10}} tickFormatter={v => `${v}%`}/>
                                    <Tooltip
                                        contentStyle={{
                                            background: "var(--surface-2)",
                                            border: "1px solid var(--panel-border)",
                                            borderRadius: 4,
                                            fontSize: 11.5
                                        }}
                                        formatter={(val: any) => [`${Number(val)}%`, "YoY Growth"]}
                                    />
                                    <Bar dataKey="pct" fill="var(--accent)" radius={[2, 2, 0, 0]}/>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    {/* Filter Bar */}
                    <div style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 12,
                        flexWrap: "wrap",
                        gap: 10
                    }}>
                        <div className="mono"
                             style={{fontSize: 11, color: "var(--text-secondary)", letterSpacing: "0.06em", fontWeight: 600}}>
                            FILTER & SEARCH ENTRIES
                        </div>
                        <button
                            onClick={() => setShowFilters(s => !s)}
                            className="mono"
                            style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 6,
                                background: showFilters || filtersActive ? "var(--panel-border)" : "var(--surface-2)",
                                border: "1px solid var(--panel-border)",
                                color: "var(--text-secondary)",
                                padding: "6px 10px",
                                borderRadius: 3,
                                fontSize: 11,
                                cursor: "pointer"
                            }}
                        >
                            <Filter size={12}/> Filter{filtersActive ? " (Active)" : ""}
                        </button>
                    </div>

                    {showFilters && (<div style={{
                            background: "var(--surface-2)",
                            border: "1px solid var(--panel-border)",
                            borderRadius: 4,
                            padding: 14,
                            marginBottom: 16
                        }}>
                            <div style={{
                                display: "grid",
                                gridTemplateColumns: "repeat(auto-fit, minmax(130px, 1fr))",
                                gap: 10,
                                marginBottom: 10
                            }}>
                                <div>
                                    <Label>Source</Label>
                                    <select value={filters.source}
                                            onChange={e => setFilters({...filters, source: e.target.value})}>
                                        <option value="all">All Sources</option>
                                        {uniqueSources.map(s => <option key={s} value={s}>{s}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <Label>From Year</Label>
                                    <select value={filters.fromYear}
                                            onChange={e => setFilters({...filters, fromYear: Number(e.target.value)})}>
                                        {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <Label>To Year</Label>
                                    <select value={filters.toYear}
                                            onChange={e => setFilters({...filters, toYear: Number(e.target.value)})}>
                                        {YEARS.map(y => <option key={y} value={y}>{y}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <Label>Min Amount ({currencySymbol})</Label>
                                    <input type="number" min="0" placeholder="—" value={filters.minAmount}
                                           onChange={e => setFilters({...filters, minAmount: e.target.value})}/>
                                </div>
                                <div>
                                    <Label>Max Amount ({currencySymbol})</Label>
                                    <input type="number" min="0" placeholder="—" value={filters.maxAmount}
                                           onChange={e => setFilters({...filters, maxAmount: e.target.value})}/>
                                </div>
                                <div>
                                    <Label>Search Notes</Label>
                                    <input placeholder="startup, dividend, raise…" value={filters.search}
                                           onChange={e => setFilters({...filters, search: e.target.value})}/>
                                </div>
                            </div>

                            {filtersActive && (<button
                                    onClick={() => setFilters({
                                        source: "all",
                                        fromYear: CAREER_START_YEAR,
                                        toYear: CURRENT_YEAR + 1,
                                        minAmount: "",
                                        maxAmount: "",
                                        search: ""
                                    })}
                                    className="row-btn mono"
                                    style={{fontSize: 11.5, gap: 4}}
                                >
                                    <X size={12}/> Clear Filters
                                </button>)}
                        </div>)}

                    {/* Year-by-Year Collapsible Ledger Tables */}
                    {activeYears.length === 0 ? (
                        <div style={{color: "var(--text-tertiary)", fontSize: 13.5, padding: "20px 0", textAlign: "center"}}>
                            {visibleEntries.length === 0 ? "No entries found. Log your first month above." : "No entries match these filters."}
                        </div>) : (activeYears.map(year => {
                            const list = coinsEntriesByYear[year] || [];
                            const yearTotal = list.reduce((s, e) => s + e.amount, 0);
                            const isOpen = expandedYear === year;
                            return (<div key={year} style={{
                                    border: "1px solid var(--panel-border)",
                                    borderRadius: 4,
                                    marginBottom: 10,
                                    overflow: "hidden"
                                }}>
                                    <button
                                        type="button"
                                        onClick={() => setExpandedYear(isOpen ? null : year)}
                                        style={{
                                            width: "100%",
                                            background: "var(--surface-2)",
                                            border: "none",
                                            padding: "12px 16px",
                                            display: "flex",
                                            justifyContent: "space-between",
                                            alignItems: "center",
                                            flexWrap: "wrap",
                                            gap: 8,
                                            color: "var(--text-primary)",
                                            cursor: "pointer"
                                        }}
                                    >
                                        <div style={{display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", minWidth: 0}}>
                                            <ChevronRight size={14} style={{
                                                transform: isOpen ? "rotate(90deg)" : "none",
                                                transition: "transform 0.15s ease",
                                                color: "var(--text-secondary)"
                                            }}/>
                                            <span style={{fontSize: 15, fontWeight: 600}}>{year}</span>
                                            <span className="mono" style={{
                                                fontSize: 11,
                                                color: "var(--text-secondary)"
                                            }}>({list.length} {list.length === 1 ? "stream entry" : "stream entries"})</span>
                                        </div>
                                        <span className="mono"
                                              style={{fontSize: 13, color: "var(--money)", fontWeight: 600}}>
                                            {formatCurrency(yearTotal)}
                                        </span>
                                    </button>

                                    {isOpen && (<div className="table-scroll">
                                            <table>
                                                <thead>
                                                <tr>
                                                    <th style={{width: 80}}>Month</th>
                                                    <th style={{width: 130}}>Amount</th>
                                                    <th style={{width: 130}}>Source</th>
                                                    <th>Notes</th>
                                                    <th style={{width: 64}}></th>
                                                </tr>
                                                </thead>
                                                <tbody>
                                                {list.map(en => (<tr key={en.id}>
                                                        <td>
                                                                <span className="mono"
                                                                      style={{fontWeight: 600, color: "var(--text-primary)"}}>
                                                                    {MONTHS[en.month - 1]}
                                                                </span>
                                                        </td>
                                                        <td className="mono" style={{
                                                            fontWeight: 600,
                                                            color: en.amount === 0 ? "var(--text-secondary)" : "var(--money)"
                                                        }}>
                                                            {formatCurrency(en.amount)}
                                                            {en.amount === 0 && (<span style={{
                                                                    fontSize: 9.5,
                                                                    marginLeft: 6,
                                                                    padding: "1px 5px",
                                                                    background: "var(--surface-2)",
                                                                    color: "var(--money)",
                                                                    borderRadius: 2,
                                                                    border: "1px solid var(--money)"
                                                                }}>
                                                                        No earnings
                                                                    </span>)}
                                                        </td>
                                                        <td>
                                                                <span className="mono tag-chip" style={{
                                                                    background: en.amount === 0 ? "var(--surface-2)" : "var(--panel-border)",
                                                                    color: en.amount === 0 ? "var(--money)" : "var(--text-primary)",
                                                                    border: en.amount === 0 ? "1px solid var(--money)" : "none"
                                                                }}>
                                                                    {en.source === "Broke / Nil" ? "No earnings" : en.source}
                                                                </span>
                                                        </td>
                                                        <td style={{
                                                            color: "var(--text-secondary)",
                                                            fontSize: 13
                                                        }}>{en.notes || "—"}</td>
                                                        <td>
                                                            <div style={{display: "flex", gap: 2}}>
                                                                <button className="row-btn"
                                                                        onClick={() => startEdit(en)}
                                                                        title="Edit entry">
                                                                    <Pencil size={13}/>
                                                                </button>
                                                                <button className="row-btn"
                                                                        onClick={() => removeEntry(en.id)}
                                                                        title="Delete entry">
                                                                    <Trash2 size={13}/>
                                                                </button>
                                                            </div>
                                                        </td>
                                                    </tr>))}
                                                </tbody>
                                            </table>
                                        </div>)}
                                </div>);
                        }))}
                </AccordionSection>

            </div>
        </div>);
}

export function AccordionSection({
                              id, isOpen, onToggle, icon, title, badge, children, headerRight
                          }: {
    id?: string;
    isOpen: boolean;
    onToggle: () => void;
    icon: React.ReactNode;
    title: string;
    badge?: React.ReactNode;
    children: React.ReactNode;
    headerRight?: React.ReactNode;
}) {
    return (
        <div id={id} style={{borderRadius: 10, overflow: "hidden", border: "1px solid var(--hairline)", background: "var(--surface)"}}>
            <div
                className="accordion-header"
                onClick={onToggle}
                style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    background: "var(--surface)",
                    cursor: "pointer",
                    userSelect: "none",
                    minHeight: 48,
                    borderBottom: isOpen ? "1px solid var(--panel-border)" : "none",
                    transition: "background 0.15s ease"
                }}
            >
                <div style={{display: "flex", alignItems: "center", gap: 10, minWidth: 0, flexWrap: "wrap"}}>
                    <div style={{display: "flex", alignItems: "center", gap: 8}}>
                        {icon}
                        <span className="mono"
                              style={{fontSize: 12, fontWeight: 700, letterSpacing: "0.06em", color: "var(--text-primary)"}}>
                            {title}
                        </span>
                    </div>
                    {badge && (<div>{badge}</div>)}
                </div>

                <div style={{display: "flex", alignItems: "center", gap: 10, flexShrink: 0}}>
                    {headerRight}
                    <ChevronDown
                        size={16}
                        style={{
                            color: "var(--text-secondary)",
                            transform: isOpen ? "rotate(0deg)" : "rotate(-90deg)",
                            transition: "transform 0.2s ease"
                        }}
                    />
                </div>
            </div>

            {isOpen && (<div className="accordion-body-content" style={{padding: "18px 20px"}}>
                    {children}
                </div>)}
        </div>);
}

export function Label({children}: { children: React.ReactNode }) {
    return <div className="mono" style={{fontSize: 10.5, color: "var(--text-tertiary)", marginBottom: 4}}>{children}</div>;
}
