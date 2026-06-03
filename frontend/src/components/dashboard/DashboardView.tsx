"use client";

import { motion } from "motion/react";
import { DashboardAgenda, AgendaItem, User } from "../../types";
import { TemporalNavigator } from "./sections/TemporalNavigator";
import { HistoricalSnapshot } from "./sections/HistoricalSnapshot";
import { RecommendedSection } from "./sections/RecommendedSection";
import { CollapsibleHabitGroup } from "./CollapsibleHabitGroup";

interface DashboardViewProps {
  agenda: DashboardAgenda;
  activeUser: User;
  timeTravelDate: Date | null;
  setTimeTravelDate: (d: Date | null) => void;
  recommendations: AgendaItem[];
  fetchAgenda: () => void;
  setEditingHabit: (h: AgendaItem) => void;
  logicalToday: string;
  setActiveTab: (t: string) => void;
  onViewAnalytics?: (id: string) => void;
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

export function DashboardView({ 
  agenda, 
  activeUser, 
  timeTravelDate, 
  setTimeTravelDate,
  recommendations,
  fetchAgenda,
  setEditingHabit,
  logicalToday,
  setActiveTab,
  onViewAnalytics = () => {}
}: DashboardViewProps) {
  return (
    <motion.div 
      variants={containerVariants}
      initial="hidden"
      animate="show"
      className="w-full flex-1 min-w-0 grid grid-cols-1 gap-6 lg:gap-12 pb-20"
    >
      <div className="flex flex-col min-h-0 space-y-12 md:space-y-20 max-w-5xl mx-auto w-full">
        <TemporalNavigator 
          timeTravelDate={timeTravelDate}
          setTimeTravelDate={setTimeTravelDate}
          logicalToday={logicalToday}
          weekStartDay={activeUser.week_start_day}
          setActiveTab={setActiveTab}
          variants={itemVariants}
        />

        {timeTravelDate && (
          <HistoricalSnapshot 
            timeTravelDate={timeTravelDate}
            setTimeTravelDate={setTimeTravelDate}
            userId={activeUser.id}
            variants={itemVariants}
          />
        )}

        {!timeTravelDate && (
          <>
            <RecommendedSection 
              recommendations={recommendations}
              fetchAgenda={fetchAgenda}
              setEditingHabit={setEditingHabit}
              logicalToday={logicalToday}
              onViewAnalytics={onViewAnalytics}
              variants={itemVariants}
              itemVariants={itemVariants}
            />

            <div className="space-y-16 md:space-y-24">
              <CollapsibleHabitGroup title="Active Deliverables" items={agenda.tier1} type="tier1" onLog={fetchAgenda} onEdit={setEditingHabit} logicalToday={logicalToday} onViewAnalytics={onViewAnalytics} />
              <CollapsibleHabitGroup title="Debt Amortization" items={agenda.tier2} type="tier2" onLog={fetchAgenda} onEdit={setEditingHabit} logicalToday={logicalToday} onViewAnalytics={onViewAnalytics} />
              <CollapsibleHabitGroup title="Cleared Sessions" items={agenda.completed} type="completed" onLog={fetchAgenda} onEdit={setEditingHabit} logicalToday={logicalToday} onViewAnalytics={onViewAnalytics} defaultOpen={false} />
            </div>
          </>
        )}
      </div>
    </motion.div>
  );
}
