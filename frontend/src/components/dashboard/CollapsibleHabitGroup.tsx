"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "motion/react";
import { ChevronDown } from "lucide-react";
import { HabitCard } from "@/components/HabitCard";
import { AgendaItem } from "@/types";
import { cn } from "@/lib/utils";

interface CollapsibleHabitGroupProps {
  title: string;
  items: AgendaItem[];
  type: "tier1" | "tier2" | "completed";
  onLog: () => void;
  onEdit: (h: AgendaItem) => void;
  logicalToday: string;
  onViewAnalytics: (id: string) => void;
  defaultOpen?: boolean;
}

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.05,
      delayChildren: 0.1
    }
  }
};

const itemVariants = {
  hidden: { opacity: 0, y: 20, scale: 0.98 },
  show: { 
    opacity: 1, 
    y: 0, 
    scale: 1,
    transition: {
      type: "spring" as const,
      stiffness: 260,
      damping: 20
    }
  }
};

export function CollapsibleHabitGroup({ 
  title, 
  items, 
  type, 
  onLog, 
  onEdit, 
  logicalToday, 
  onViewAnalytics,
  defaultOpen = true 
}: CollapsibleHabitGroupProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  if (items.length === 0) return null;

  return (
    <motion.section variants={itemVariants} className="space-y-8">
      <div className="flex items-center justify-between border-b border-border/50 pb-6">
        <div className="flex items-center gap-4">
          <h2 className="text-2xl font-black text-foreground uppercase tracking-tight font-heading leading-none">{title}</h2>
          <span className="px-2.5 py-1 bg-muted rounded-lg text-[10px] font-black text-muted-foreground font-mono">{items.length}</span>
        </div>
        <button 
          onClick={() => setIsOpen(!isOpen)}
          className="p-2 hover:bg-primary/10 rounded-xl transition-all text-primary"
        >
          <ChevronDown className={cn("w-6 h-6 transition-transform duration-500", !isOpen && "-rotate-90")} />
        </button>
      </div>
      
      <AnimatePresence>
        {isOpen && (
          <motion.div 
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <motion.div 
              variants={containerVariants}
              initial="hidden"
              animate="show"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-8 py-4"
            >
              {items.map((item) => (
                <motion.div key={item.habit_id} variants={itemVariants}>
                  <HabitCard 
                    item={item} 
                    type={type} 
                    onLog={onLog} 
                    onEdit={() => onEdit(item)} 
                    logicalToday={logicalToday}
                    isDashboard
                    onViewAnalytics={onViewAnalytics}
                  />
                </motion.div>
              ))}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
