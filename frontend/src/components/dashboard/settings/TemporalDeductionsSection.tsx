"use client";

import { useState } from "react";
import { Clock, Trash2, Settings as SettingsIcon, CheckCircle2, Plus, X } from "lucide-react";
import { User } from "@/types";

interface TemporalDeductionsSectionProps {
  activeUser: User;
  updateBuffers: (buffers: Record<string, number>) => void;
}

export function TemporalDeductionsSection({ 
  activeUser, 
  updateBuffers 
}: TemporalDeductionsSectionProps) {
  const [newBufferName, setNewBufferName] = useState("");
  const [newBufferMins, setNewBufferMins] = useState("");
  const [newBufferUnit, setNewBufferUnit] = useState("mins");
  const [editingBufferName, setEditingBufferName] = useState<string | null>(null);

  const handleAddBuffer = () => {
    if (newBufferName && newBufferMins) {
      let val = parseFloat(newBufferMins);
      if (newBufferUnit === "mins") val *= 60;
      else if (newBufferUnit === "hours") val *= 3600;
      
      const newBuffers = { ...activeUser.daily_buffers };
      
      if (editingBufferName && editingBufferName !== newBufferName) {
        delete newBuffers[editingBufferName];
      }

      if (editingBufferName === newBufferName) {
        newBuffers[newBufferName] = Math.round(val);
      } else {
        const existing = newBuffers[newBufferName] || 0;
        newBuffers[newBufferName] = Math.round(existing + val);
      }
      
      updateBuffers(newBuffers);
      setNewBufferName("");
      setNewBufferMins("");
      setEditingBufferName(null);
    }
  };

  return (
    <section className="p-8 bg-card border border-border rounded-3xl space-y-6">
      <div className="flex items-center gap-4">
        <div className="p-3 bg-orange-500/10 rounded-xl">
          <Clock className="w-6 h-6 text-orange-500" />
        </div>
        <div>
          <h3 className="text-lg font-bold uppercase tracking-tight font-heading">Temporal Deductions</h3>
          <p className="text-xxs font-bold text-muted-foreground uppercase tracking-widest">Daily capacity buffers</p>
        </div>
      </div>
      
      <div className="space-y-4 pt-4 border-t border-border">
        <div className="grid gap-3">
          {Object.entries(activeUser.daily_buffers).map(([name, seconds]) => {
            const val = Number(seconds);
            const display = val >= 3600 ? `${(val/3600).toFixed(1)} HRS` : val >= 60 ? `${(val/60).toFixed(0)} MINS` : `${val} SECS`;
            return (
              <div key={name} className="flex items-center justify-between p-4 bg-muted/30 border border-border/50 rounded-2xl group">
                <div className="flex items-center gap-3">
                  <span className="text-xs font-bold uppercase tracking-widest">{name}</span>
                  <span className="text-xs font-mono text-primary font-bold">{display}</span>
                </div>
                <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-all">
                  <button 
                    onClick={() => {
                      setEditingBufferName(name);
                      setNewBufferName(name);
                      if (val >= 3600) {
                        setNewBufferMins((val/3600).toString());
                        setNewBufferUnit("hours");
                      } else if (val >= 60) {
                        setNewBufferMins((val/60).toString());
                        setNewBufferUnit("mins");
                      } else {
                        setNewBufferMins(val.toString());
                        setNewBufferUnit("secs");
                      }
                    }}
                    className="p-2 text-muted-foreground hover:text-primary transition-colors"
                  >
                    <SettingsIcon className="w-4 h-4" />
                  </button>
                  <button 
                    onClick={() => {
                      const newBuffers = { ...activeUser.daily_buffers };
                      delete newBuffers[name];
                      updateBuffers(newBuffers);
                    }}
                    className="p-2 text-muted-foreground hover:text-destructive transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col md:flex-row gap-3 p-4 bg-primary/5 rounded-2xl border border-primary/10">
          <input 
            placeholder="BUFFER_NAME"
            value={newBufferName}
            onChange={(e) => setNewBufferName(e.target.value.toUpperCase())}
            className="flex-1 bg-background border border-border rounded-xl px-4 py-2 text-xs font-mono font-bold focus:ring-1 ring-primary outline-none uppercase"
          />
          <div className="flex gap-2">
            <input 
              type="number"
              placeholder="VALUE"
              value={newBufferMins}
              onChange={(e) => setNewBufferMins(e.target.value)}
              className="w-24 bg-background border border-border rounded-xl px-4 py-2 text-xs font-mono w-full focus:ring-1 ring-primary outline-none"
            />
            <select 
              value={newBufferUnit}
              onChange={(e) => setNewBufferUnit(e.target.value)}
              className="bg-background border border-border rounded-xl px-2 py-2 text-xs font-mono font-bold focus:ring-1 ring-primary outline-none"
            >
              <option value="secs">SECS</option>
              <option value="mins">MINS</option>
              <option value="hours">HOURS</option>
            </select>
            <button 
              onClick={handleAddBuffer}
              className="bg-primary text-primary-foreground p-3 rounded-xl hover:brightness-110 transition-all shadow-lg shadow-primary/20"
            >
              {editingBufferName ? <CheckCircle2 className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            </button>
            {editingBufferName && (
              <button 
                onClick={() => {
                  setEditingBufferName(null);
                  setNewBufferName("");
                  setNewBufferMins("");
                }}
                className="bg-muted text-muted-foreground p-3 rounded-xl hover:bg-muted/80 transition-all"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
