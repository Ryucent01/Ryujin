"use client";

import React, { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Bell, Search, UserCircle, AlertTriangle, X } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

type Reminder = {
    id: string;
    message: string;
    triggerTime: string;
};

const routeTitles: Record<string, string> = {
    "/": "Supply Chain Intelligence",
    "/overview": "Global Overview",
    "/integrations": "ERP Integrations",
    "/maintenance": "Maintenance Hub",
    "/swarm": "Agent Swarm Topology",
    "/settings": "Core Settings",
};

export default function Header() {
    const pathname = usePathname();
    const currentTitle = routeTitles[pathname] || "Ryujin Command Center";
    const [alerts, setAlerts] = useState<Reminder[]>([]);

    useEffect(() => {
        const fetchReminders = async () => {
            try {
                const res = await fetch("/api/reminders");
                if (res.ok) {
                    const data = await res.json();
                    if (data.triggered && data.triggered.length > 0) {
                        setAlerts(data.triggered);
                    } else {
                        setAlerts([]);
                    }
                }
            } catch (e) {
                console.error("Failed to fetch reminders", e);
            }
        };

        fetchReminders();
        const interval = setInterval(fetchReminders, 5000);
        return () => clearInterval(interval);
    }, []);

    const dismissAlert = async (id: string) => {
        // Optimistic UI update
        setAlerts(prev => prev.filter(r => r.id !== id));

        try {
            await fetch("/api/reminders", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ id })
            });
        } catch (e) {
            console.error("Failed to dismiss alert", e);
        }
    };

    return (
        <>
            <header className="h-20 glass border-b border-[#ffffff10] flex items-center justify-between px-8 sticky top-0 z-50">
                <div className="flex items-center gap-4">
                    <h1 className="text-2xl font-bold tracking-tight text-white flex items-center gap-3">
                        {currentTitle}
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-[var(--color-accent)]/20 text-[var(--color-accent)] border border-[var(--color-accent)]/30">
                            AGENT ACTIVE
                        </span>
                    </h1>
                </div>

                <div className="flex items-center gap-6">
                    {/* Search Bar */}
                    <div className="relative group">
                        <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 group-focus-within:text-[var(--color-accent)] transition-colors" />
                        <input
                            type="text"
                            placeholder="Query Agent..."
                            className="bg-black/30 border border-[#ffffff10] rounded-full pl-10 pr-4 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-[var(--color-accent)] focus:ring-1 focus:ring-[var(--color-accent)] transition-all w-64"
                        />
                    </div>

                    {/* Quick Tools */}
                    <div className="flex items-center gap-4 border-l border-[#ffffff10] pl-6">
                        <button className="relative p-2 text-zinc-400 hover:text-white transition-colors">
                            <Bell className="w-5 h-5" />
                            {alerts.length > 0 && <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[var(--color-accent)] rounded-full animate-pulse" />}
                        </button>
                        <button className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/5 hover:bg-white/10 transition-colors border border-[#ffffff10]">
                            <UserCircle className="w-5 h-5 text-zinc-300" />
                            <div className="flex flex-col items-start ml-1">
                                <span className="text-xs font-semibold text-white leading-tight">System Admin</span>
                                <span className="text-[10px] text-zinc-400 leading-tight">Facility A-12</span>
                            </div>
                        </button>
                    </div>
                </div>
            </header>

            {/* Proactive Agent Notifications Overlay */}
            <div className="fixed top-24 right-8 z-[100] flex flex-col gap-3 w-96">
                <AnimatePresence>
                    {alerts.map(alert => (
                        <motion.div
                            key={alert.id}
                            initial={{ opacity: 0, y: -20, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.95, filter: "blur(5px)" }}
                            className="glass border border-[var(--color-accent)]/50 bg-[#ff4500]/10 p-4 rounded-xl shadow-2xl relative overflow-hidden"
                        >
                            <div className="absolute top-0 left-0 w-1 h-full bg-[#ff4500]" />
                            <div className="flex items-start gap-3">
                                <AlertTriangle className="w-5 h-5 text-[#ff4500] shrink-0 mt-0.5" />
                                <div className="flex-1">
                                    <h4 className="text-sm font-bold text-white mb-1">Ryujin Proactive Alert</h4>
                                    <p className="text-sm text-zinc-300">{alert.message}</p>
                                </div>
                                <button
                                    onClick={() => dismissAlert(alert.id)}
                                    className="p-1 text-zinc-400 hover:text-white hover:bg-white/10 rounded-lg transition-colors"
                                    aria-label="Dismiss Alert"
                                >
                                    <X className="w-4 h-4" />
                                </button>
                            </div>
                        </motion.div>
                    ))}
                </AnimatePresence>
            </div>
        </>
    );
}
