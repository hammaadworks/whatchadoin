"use client";

import { Settings as SettingsIcon } from "lucide-react";
import { TimezoneSetting } from "@/components/dashboard/TimezoneSetting";
import { fetchApi } from "@/lib/api";
import { User } from "@/types";

interface TemporalProtocolSectionProps {
  activeUser: User;
  fetchUserProfile: () => void;
  fetchAgenda: () => void;
}

export function TemporalProtocolSection({ 
  activeUser, 
  fetchUserProfile, 
  fetchAgenda 
}: TemporalProtocolSectionProps) {
  return (
    <section id="temporal-protocol" className="p-8 bg-card border border-border rounded-3xl space-y-6">
      <div className="flex items-center gap-4">
        <div className="p-3 bg-indigo-500/10 rounded-xl">
          <SettingsIcon className="w-6 h-6 text-indigo-500" />
        </div>
        <div>
          <h3 className="text-lg font-bold uppercase tracking-tight font-heading">Temporal Protocol</h3>
          <p className="text-xxs font-bold text-muted-foreground uppercase tracking-widest">System timing preferences</p>
        </div>
      </div>
      
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-border">
        <div className="grid gap-2">
          <label className="text-xs font-black text-muted-foreground uppercase tracking-widest ml-1">Day Start Hour (0-23)</label>
          <select 
            value={activeUser.day_start_hour}
            onChange={async (e) => {
              try {
                await fetchApi(`/users/${activeUser.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ day_start_hour: parseInt(e.target.value) })
                });
                fetchUserProfile();
              } catch (err) { console.error(err); }
            }}
            className="p-4 bg-muted/50 border border-border rounded-2xl font-bold focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {Array.from({ length: 24 }).map((_, i) => (
              <option key={i} value={i}>{i}:00 {i < 12 ? 'AM' : 'PM'}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <label className="text-xs font-black text-muted-foreground uppercase tracking-widest ml-1">Week Start Day</label>
          <select 
            value={activeUser.week_start_day}
            onChange={async (e) => {
              try {
                await fetchApi(`/users/${activeUser.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ week_start_day: parseInt(e.target.value) })
                });
                fetchUserProfile();
              } catch (err) { console.error(err); }
            }}
            className="p-4 bg-muted/50 border border-border rounded-2xl font-bold focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map((day, i) => (
              <option key={i} value={i}>{day}</option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <label className="text-xs font-black text-muted-foreground uppercase tracking-widest ml-1">Surplus Fill Direction</label>
          <select 
            value={activeUser.fill_direction || "start_date"}
            onChange={async (e) => {
              try {
                await fetchApi(`/users/${activeUser.id}`, {
                  method: "PATCH",
                  body: JSON.stringify({ fill_direction: e.target.value })
                });
                fetchUserProfile();
                fetchAgenda();
              } catch (err) { console.error(err); }
            }}
            className="p-4 bg-muted/50 border border-border rounded-2xl font-bold focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            <option value="start_date">From Genesis (Oldest First)</option>
            <option value="today">From Today (Closest First)</option>
          </select>
        </div>
        <TimezoneSetting user={activeUser} onUpdate={fetchUserProfile} />
      </div>
    </section>
  );
}
