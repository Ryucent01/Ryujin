"use client";

import React, { useEffect, useState } from "react";
import { Cpu, HardDrive, Shield, Activity, Laptop } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

type AgentStatus = {
    userId: string;
    hostname: string;
    platform: string;
    cpuLoad: string;
    memUsage: string;
    sentinelMode: "active" | "passive";
    lastSeen: number;
};

export default function SwarmFleetCards() {
    const [fleet, setFleet] = useState<AgentStatus[]>([]);
    const [loading, setLoading] = useState(true);

    const fetchFleet = async () => {
        try {
            // The Bouncer runs on 4003 by default in local dev
            const res = await fetch("http://localhost:4003/api/fleet-status");
            if (!res.ok) throw new Error("Fleet API offline");
            const data = await res.json();
            setFleet(data);
        } catch (err) {
            console.warn("Synchronizing swarm telemetry...");
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchFleet();
        const interval = setInterval(fetchFleet, 5000); // Pulse every 5s
        return () => clearInterval(interval);
    }, []);

    if (loading && fleet.length === 0) {
        return (
            <div className="flex items-center gap-3 p-6 bg-black/20 rounded-xl border border-[#ffffff05] animate-pulse">
                <Activity className="w-5 h-5 text-zinc-600" />
                <span className="text-zinc-500 text-sm tracking-widest uppercase">Synchronizing Fleet Telemetry...</span>
            </div>
        );
    }

    if (fleet.length === 0) {
        return (
            <div className="bg-black/20 rounded-xl border border-[#ffffff05] p-10 text-center">
                <Activity className="w-8 h-8 text-zinc-700 mx-auto mb-4" />
                <p className="text-zinc-500 text-sm italic">No active agents detected in the swarm. Start Ryujin on a host PC to begin monitoring.</p>
            </div>
        );
    }

    return (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <AnimatePresence mode="popLayout">
                {fleet.map((agent) => (
                    <motion.div
                        key={agent.userId}
                        layout
                        initial={{ opacity: 0, scale: 0.95 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.9 }}
                        className="glass border border-[#ffffff10] p-5 rounded-2xl relative overflow-hidden group hover:border-[var(--color-accent)]/30 transition-colors"
                    >
                        <div className="absolute top-0 right-0 p-4">
                            <Activity className="w-4 h-4 text-green-500 animate-pulse" />
                        </div>

                        <div className="flex items-center gap-4 mb-6">
                            <div className="w-12 h-12 rounded-xl bg-[var(--color-accent)]/10 border border-[var(--color-accent)]/20 flex items-center justify-center group-hover:bg-[var(--color-accent)]/20 transition-colors">
                                <Laptop className="w-6 h-6 text-[var(--color-accent)]" />
                            </div>
                            <div>
                                <h3 className="text-white font-bold text-base tracking-tight">{agent.hostname}</h3>
                                <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-medium mt-0.5">
                                    {agent.platform} • ID: {agent.userId.substring(0, 8)}...
                                </p>
                            </div>
                        </div>

                        <div className="space-y-4">
                            {/* CPU Load Section */}
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2 text-zinc-400 text-[10px] uppercase tracking-wider font-bold">
                                        <Cpu className="w-3 h-3 text-[var(--color-accent)]" />
                                        <span>CPU Load</span>
                                    </div>
                                    <span className="text-white font-mono text-xs">{agent.cpuLoad}</span>
                                </div>
                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <motion.div
                                        className="h-full bg-[var(--color-accent)] shadow-[0_0_10px_var(--color-accent)]"
                                        initial={{ width: 0 }}
                                        animate={{ width: `${Math.min(parseFloat(agent.cpuLoad) * 20, 100)}%` }} // Normalized for visual avg
                                        transition={{ type: "spring", bounce: 0, duration: 1 }}
                                    />
                                </div>
                            </div>

                            {/* Memory Usage Section */}
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <div className="flex items-center gap-2 text-zinc-400 text-[10px] uppercase tracking-wider font-bold">
                                        <HardDrive className="w-3 h-3 text-blue-400" />
                                        <span>Memory Usage</span>
                                    </div>
                                    <span className="text-white font-mono text-xs">{agent.memUsage}%</span>
                                </div>
                                <div className="w-full h-1.5 bg-white/5 rounded-full overflow-hidden">
                                    <motion.div
                                        className="h-full bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.5)]"
                                        initial={{ width: 0 }}
                                        animate={{ width: `${agent.memUsage}%` }}
                                        transition={{ type: "spring", bounce: 0, duration: 1 }}
                                    />
                                </div>
                            </div>
                        </div>

                        <div className="mt-6 pt-5 border-t border-[#ffffff05] flex items-center justify-between">
                            <div className="flex items-center gap-2">
                                <Shield className={agent.sentinelMode === "active" ? "w-4 h-4 text-green-500" : "w-4 h-4 text-zinc-600"} />
                                <span className={agent.sentinelMode === "active" ? "text-[10px] text-green-500 font-bold uppercase" : "text-[10px] text-zinc-500 uppercase"}>
                                    Sentinel: {agent.sentinelMode}
                                </span>
                            </div>
                            <span className="text-[10px] text-zinc-500 font-medium">
                                Pulse: {new Date(agent.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                            </span>
                        </div>
                    </motion.div>
                ))}
            </AnimatePresence>
        </div>
    );
}
