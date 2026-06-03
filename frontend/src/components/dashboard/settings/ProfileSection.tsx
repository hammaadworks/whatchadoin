"use client";

import { User as UserIcon } from "lucide-react";
import { User } from "@/types";

interface ProfileSectionProps {
  activeUser: User;
}

export function ProfileSection({ activeUser }: ProfileSectionProps) {
  return (
    <section className="p-8 bg-card border border-border rounded-3xl space-y-6">
      <div className="flex items-center gap-4">
        <div className="p-3 bg-primary/10 rounded-xl">
          <UserIcon className="w-6 h-6 text-primary" />
        </div>
        <div>
          <h3 className="text-lg font-bold uppercase tracking-tight font-heading">Identity Profile</h3>
          <p className="text-xxs font-bold text-muted-foreground uppercase tracking-widest">Secure Node: {activeUser.id}</p>
        </div>
      </div>
      
      <div className="grid gap-6 pt-4 border-t border-border">
        <div className="grid gap-2">
          <label className="text-xs font-black text-muted-foreground uppercase tracking-widest ml-1">Identity ID</label>
          <div className="p-4 bg-muted/50 border border-border rounded-2xl font-mono text-sm">{activeUser.username}</div>
        </div>
      </div>
    </section>
  );
}
