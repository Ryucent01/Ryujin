"use client";

import React from "react";
import { Bot } from "lucide-react";
import SwarmNodeGraph from "@/components/SwarmNodeGraph";
import SwarmFleetCards from "@/components/SwarmFleetCards";

export default function AgentSwarmPage() {
    return (
        <div className="p-8 pb-20 h-full flex flex-col space-y-10">
            <header className="shrink-0">
                <h1 className="text-4xl font-black text-white tracking-tighter flex items-center gap-3">
                    <Bot className="w-10 h-10 text-[var(--color-accent)]" />
                    Swarm Intelligence
                </h1>
                <p className="text-zinc-400 mt-2 font-medium">
                    Real-time fleet telemetry and autonomous micro-agent topology.
                </p>
            </header>

            <section className="shrink-0">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xs uppercase tracking-[0.2em] font-black text-zinc-500">Live Fleet Pulse</h2>
                    <div className="h-px bg-white/5 flex-grow mx-4" />
                </div>
                <SwarmFleetCards />
            </section>

            <section className="flex-grow flex flex-col">
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-xs uppercase tracking-[0.2em] font-black text-zinc-500">Global Node Topology</h2>
                    <div className="h-px bg-white/5 flex-grow mx-4" />
                </div>
                <div className="w-full h-[600px] relative flex-grow min-h-[500px]">
                    <SwarmNodeGraph />
                </div>
            </section>
        </div>
    );
}
