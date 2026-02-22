"use client";

import React, { useEffect, useState } from "react";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import StatsCard from "@/components/StatsCard";
import AgentActivity from "@/components/AgentActivity";
import AgentChat from "@/components/AgentChat";
import { Users, Cpu, HardDrive, Clock } from "lucide-react";
import { useChat } from "ai/react";

export default function Home() {
  const { messages, input, handleInputChange, handleSubmit, isLoading } = useChat();
  const [telemetry, setTelemetry] = useState({
    cpu: 0,
    memory: 0,
    activeAgents: 4,
    uptime: "0h 0m"
  });

  useEffect(() => {
    const fetchTelemetry = async () => {
      try {
        const res = await fetch("/api/telemetry");
        const data = await res.json();
        setTelemetry(data);
      } catch (e) {
        console.error("Telemetry fetch failed", e);
      }
    };

    fetchTelemetry();
    const interval = setInterval(fetchTelemetry, 5000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="flex min-h-screen bg-[var(--color-background)]">
      <Sidebar />
      <div className="flex-1 ml-64 flex flex-col">
        <Header />

        <main className="flex-1 p-8 overflow-y-auto">
          <div className="max-w-7xl mx-auto space-y-8">

            <div>
              <h2 className="text-3xl font-bold text-white tracking-tight mb-2">Supply Chain Overview</h2>
              <p className="text-zinc-400">Monitor unified autonomous agent activity across the global supply network.</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <StatsCard
                title="Active Agents"
                value={String(telemetry.activeAgents)}
                change="+1"
                isPositive
                icon={Users}
                delay={0}
              />
              <StatsCard
                title="CPU Load"
                value={`${telemetry.cpu}%`}
                change="Live"
                isNeutral
                icon={Cpu}
                delay={100}
              />
              <StatsCard
                title="RAM Usage"
                value={`${telemetry.memory}%`}
                change="Optimized"
                isPositive
                icon={HardDrive}
                delay={200}
              />
              <StatsCard
                title="System Uptime"
                value={telemetry.uptime}
                change="Active"
                isNeutral
                icon={Clock}
                delay={300}
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2">
                <AgentChat
                  messages={messages}
                  input={input}
                  handleInputChange={handleInputChange}
                  handleSubmit={handleSubmit}
                  isLoading={isLoading}
                />
              </div>

              <div className="lg:col-span-1 h-[400px]">
                <AgentActivity messages={messages} />
              </div>
            </div>

          </div>
        </main>
      </div>
    </div>
  );
}
