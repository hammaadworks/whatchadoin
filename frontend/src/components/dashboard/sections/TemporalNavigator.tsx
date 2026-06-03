"use client";

import { motion, Variants } from "motion/react";
import { format } from "date-fns";
import { Clock } from "lucide-react";
import { CalendarWidget } from "@/components/CalendarWidget";

interface TemporalNavigatorProps {
  timeTravelDate: Date | null;
  setTimeTravelDate: (d: Date | null) => void;
  logicalToday: string;
  weekStartDay: number;
  setActiveTab: (t: string) => void;
  variants: Variants;
}

export function TemporalNavigator({
  timeTravelDate,
  setTimeTravelDate,
  logicalToday,
  weekStartDay,
  setActiveTab,
  variants
}: TemporalNavigatorProps) {
  return (
    <motion.section variants={variants} className="glass-card rounded-[2rem] sm:rounded-[3rem] shadow-2xl border border-border/50 overflow-hidden">
      <div className="flex flex-col xl:flex-row divide-y xl:divide-y-0 xl:divide-x divide-border/50">
        <div className="p-6 sm:p-8 xl:w-1/3 bg-primary/5 flex flex-col justify-between gap-6">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-primary/10 rounded-[1rem] shadow-inner shrink-0">
              <Clock className="w-6 h-6 text-primary" />
            </div>
            <div className="space-y-1 overflow-hidden">
              <h4 className="text-xs font-black uppercase tracking-[0.4em] font-heading text-foreground/40 leading-tight">Temporal_Navigator</h4>
            </div>
          </div>
          <div className="space-y-6">
            <div className="p-5 bg-background/50 rounded-[1.5rem] border border-border/50 shadow-sm">
              <p className="text-[10px] font-black text-muted-foreground uppercase tracking-widest mb-2 font-mono">Status_Report</p>
              <div className="flex items-end justify-between">
                <span className="text-3xl font-black font-heading text-foreground leading-none">{format(timeTravelDate || new Date(), "MMM dd")}</span>
                <span className="text-[10px] font-black uppercase tracking-widest bg-emerald-500/10 text-emerald-500 px-3 py-1 rounded-lg">SYNC_OK</span>
              </div>
            </div>
            {!timeTravelDate && (
              <div className="flex items-center gap-3 px-4 py-3 bg-primary/5 rounded-2xl border border-primary/20">
                <div className="w-2 h-2 rounded-full bg-primary animate-pulse shrink-0" />
                <span className="text-xs font-black uppercase tracking-[0.2em] text-primary/70">Real-Time Active</span>
              </div>
            )}
          </div>
        </div>
        <div className="p-6 sm:p-8 xl:flex-1 bg-card">
          <div className="w-full max-w-2xl mx-auto">
            <CalendarWidget 
              onDateSelect={(d) => {
                setTimeTravelDate(d);
                setActiveTab("dashboard");
              }} 
              logicalToday={logicalToday} 
              weekStartDay={weekStartDay}
            />
          </div>
        </div>
      </div>
    </motion.section>
  );
}
