"use client";

import { motion, Variants } from "motion/react";
import { format } from "date-fns";
import { History } from "lucide-react";
import { TimeTravelInline } from "../TimeTravelInline";

interface HistoricalSnapshotProps {
  timeTravelDate: Date;
  setTimeTravelDate: (d: Date | null) => void;
  userId: string;
  variants: Variants;
}

export function HistoricalSnapshot({
  timeTravelDate,
  setTimeTravelDate,
  userId,
  variants
}: HistoricalSnapshotProps) {
  return (
    <motion.div variants={variants} className="space-y-12">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between bg-primary/5 p-8 rounded-[3rem] border border-primary/20 gap-8 shadow-inner">
        <div className="flex items-center gap-6">
          <div className="p-4 bg-primary text-background rounded-2xl shadow-xl shrink-0">
            <History className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-3xl font-black uppercase font-heading tracking-tight leading-none mb-2 text-primary">Historical Snapshot</h2>
            <p className="text-sm font-black text-foreground/60 uppercase tracking-[0.3em] font-mono">{format(timeTravelDate, "MMMM do, yyyy")}</p>
          </div>
        </div>
        <button 
          onClick={() => setTimeTravelDate(null)}
          className="px-10 py-4 bg-background border-2 border-primary/20 text-primary rounded-2xl text-xs font-black uppercase tracking-widest hover:scale-[1.02] active:scale-95 transition-all shadow-lg"
        >
          Return to Present
        </button>
      </div>
      <TimeTravelInline userId={userId} date={timeTravelDate} />
    </motion.div>
  );
}
