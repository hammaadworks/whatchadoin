"use client";

import { motion, Variants } from "motion/react";
import { Zap } from "lucide-react";
import { HabitCard } from "@/components/HabitCard";
import { AgendaItem } from "@/types";

interface RecommendedSectionProps {
  recommendations: AgendaItem[];
  fetchAgenda: () => void;
  setEditingHabit: (h: AgendaItem) => void;
  logicalToday: string;
  onViewAnalytics: (id: string) => void;
  variants: Variants;
  itemVariants: Variants;
}

export function RecommendedSection({
  recommendations,
  fetchAgenda,
  setEditingHabit,
  logicalToday,
  onViewAnalytics,
  variants,
  itemVariants
}: RecommendedSectionProps) {
  if (recommendations.length === 0) return null;

  return (
    <motion.section variants={variants} className="space-y-8">
      <div className="flex items-center gap-6 border-b border-border/50 pb-8">
        <div className="p-3 bg-primary/20 rounded-2xl shrink-0">
          <Zap className="w-5 h-5 text-primary" />
        </div>
        <div>
          <h2 className="text-3xl font-black text-foreground uppercase tracking-tight font-heading leading-none">Recommended Next</h2>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 gap-8">
        {recommendations.slice(0, 3).map((item) => (
          <motion.div key={item.habit_id} variants={itemVariants} className="relative group h-full">
            <HabitCard 
              item={item} 
              type="tier1" 
              onLog={fetchAgenda} 
              onEdit={() => setEditingHabit(item)} 
              logicalToday={logicalToday} 
              isDashboard 
              onViewAnalytics={onViewAnalytics} 
            />
          </motion.div>
        ))}
      </div>
    </motion.section>
  );
}
