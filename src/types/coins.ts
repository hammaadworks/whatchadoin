export interface CoinsEntry {
    id: string;
    year: number;
    month: number;
    amount: number;
    source: string;
    notes?: string;
    date?: string; // YYYY-MM
    createdAt?: number;
    [key: string]: unknown;
}

export interface CoinsTarget {
    [year: string]: number;
}



