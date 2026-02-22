"use client";

import React from "react";
import { type LucideIcon } from "lucide-react";
import clsx from "clsx";

interface StatsCardProps {
    title: string;
    value: string;
    change: string;
    isPositive?: boolean;
    isNeutral?: boolean;
    icon: LucideIcon;
    delay?: number;
}

export default function StatsCard({ title, value, change, isPositive, isNeutral, icon: Icon, delay = 0 }: StatsCardProps) {
    return (
        <div
            className="glass-panel rounded-2xl p-6 relative overflow-hidden group hover:border-[var(--color-accent)]/30 transition-colors duration-500"
            style={{ animationDelay: `${delay}ms` }}
        >
            <div className="absolute -right-6 -top-6 text-white/5 group-hover:text-[var(--color-accent)]/10 transition-colors duration-500 transform group-hover:scale-110">
                <Icon className="w-32 h-32" />
            </div>

            <div className="relative z-10 flex flex-col gap-4">
                <div className="flex items-center justify-between">
                    <p className="text-zinc-400 font-medium text-sm tracking-wide uppercase">{title}</p>
                    <div className="p-2 rounded-lg bg-white/5 border border-white/10 text-zinc-300">
                        <Icon className="w-5 h-5" />
                    </div>
                </div>

                <div>
                    <h3 className="text-4xl font-bold text-white mb-2">{value}</h3>
                    <p className={clsx(
                        "text-sm font-medium flex items-center gap-1.5",
                        isNeutral ? "text-zinc-400" : (isPositive ? "text-emerald-400" : "text-[var(--color-accent)]")
                    )}>
                        <span className={clsx(
                            "px-1.5 py-0.5 rounded text-xs font-bold",
                            isNeutral ? "bg-zinc-500/20" : (isPositive ? "bg-emerald-500/20" : "bg-[var(--color-accent)]/20")
                        )}>
                            {change}
                        </span>
                        <span className="text-zinc-500">vs last hour</span>
                    </p>
                </div>
            </div>
        </div>
    );
}
