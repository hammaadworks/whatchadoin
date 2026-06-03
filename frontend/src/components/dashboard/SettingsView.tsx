"use client";

import { User } from "@/types";
import { AiConfigSection } from "./settings/AiConfigSection";
import { ProfileSection } from "./settings/ProfileSection";
import { TemporalProtocolSection } from "./settings/TemporalProtocolSection";
import { TemporalDeductionsSection } from "./settings/TemporalDeductionsSection";

interface SettingsViewProps {
  activeUser: User;
  fetchUserProfile: () => void;
  fetchAgenda: () => void;
  handleUserSelect: (user: User | null) => void;
  updateBuffers: (buffers: Record<string, number>) => void;
}

export function SettingsView({
  activeUser,
  fetchUserProfile,
  fetchAgenda,
  handleUserSelect,
  updateBuffers
}: SettingsViewProps) {
  return (
    <div className="max-w-3xl space-y-12 pb-20">
      <h2 className="text-3xl font-black uppercase tracking-tight font-heading">Core Configuration</h2>
      
      <div className="space-y-8">
        <AiConfigSection />
        
        <ProfileSection activeUser={activeUser} />

        <TemporalProtocolSection 
          activeUser={activeUser} 
          fetchUserProfile={fetchUserProfile} 
          fetchAgenda={fetchAgenda} 
        />

        <TemporalDeductionsSection 
          activeUser={activeUser} 
          updateBuffers={updateBuffers} 
        />

        <section className="pt-8 flex justify-between items-center">
          <div className="space-y-1">
            <h3 className="text-xs font-bold uppercase tracking-widest text-destructive">Termination Protocol</h3>
            <p className="text-xxs text-muted-foreground uppercase font-medium">Reset this session and logout</p>
          </div>
          <button 
            onClick={() => handleUserSelect(null)}
            className="px-6 py-3 bg-destructive/10 text-destructive border border-destructive/20 rounded-xl text-xs font-black uppercase tracking-widest hover:bg-destructive hover:text-white transition-all"
          >
            Terminate_Session
          </button>
        </section>
      </div>
    </div>
  );
}
