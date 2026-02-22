"use client";

import React, { useEffect, useState } from "react";
import { Terminal, Database, ArrowRight, CheckCircle2, AlertCircle, Workflow } from "lucide-react";
import { Message } from "ai";
import clsx from "clsx";

interface AgentActivityProps {
    messages: Message[];
}

export default function AgentActivity({ messages }: AgentActivityProps) {
    // Flatten tool invocations from all messages to create a linear log feed
    const liveLogs = messages.flatMap(m => m.toolInvocations || []);

    return (
        <div className="glass-panel flex flex-col h-full rounded-2xl border border-[var(--color-accent)]/20 overflow-hidden">
            <div className="px-6 py-4 border-b border-[#ffffff10] bg-black/40 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <Terminal className="w-5 h-5 text-[var(--color-accent)]" />
                    <h2 className="font-semibold text-white tracking-wide">Live Agent Telemetry</h2>
                </div>
                <div className="flex items-center gap-2">
                    <span className="relative flex h-3 w-3">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[var(--color-accent)] opacity-75"></span>
                        <span className="relative inline-flex rounded-full h-3 w-3 bg-[var(--color-accent)]"></span>
                    </span>
                    <span className="text-xs text-zinc-400 uppercase tracking-widest font-mono">Stream Active</span>
                </div>
            </div>

            <div className="flex-1 p-6 font-mono text-sm overflow-y-auto flex flex-col gap-3">
                {liveLogs.length === 0 && (
                    <div className="text-zinc-500 italic mt-4">System idle. Waiting for logical commands...</div>
                )}

                {liveLogs.map((tool) => (
                    <div
                        key={tool.toolCallId}
                        className="p-3 rounded-lg flex items-start gap-4 border bg-[var(--color-accent)]/5 border-[var(--color-accent)]/20"
                    >
                        <div className="flex-1 flex items-start gap-2">
                            {tool.toolName === "queryInventory" ? (
                                <Database className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                            ) : (
                                <AlertCircle className="w-4 h-4 text-amber-400 mt-0.5 shrink-0" />
                            )}

                            <div className="flex flex-col gap-1 w-full">
                                <span className="font-medium text-[var(--color-accent)]">
                                    Executing: {tool.toolName}
                                </span>

                                {tool.state === "call" && (
                                    <span className="text-zinc-400 animate-pulse text-xs">Awaiting node response...</span>
                                )}

                                {tool.state === "result" && (
                                    <>
                                        <span className="text-emerald-400 text-xs flex items-center gap-1">
                                            <CheckCircle2 className="w-3 h-3" /> Node returned 200 OK
                                        </span>
                                        <pre className="text-xs text-zinc-300 mt-2 bg-black/50 p-2 rounded overflow-x-auto border border-white/5">
                                            {JSON.stringify(tool.result, null, 2)}
                                        </pre>
                                    </>
                                )}
                            </div>
                        </div>
                    </div>
                ))}

                <div className="flex items-center gap-3 text-zinc-500 mt-2 px-3 animate-pulse">
                    <span>_</span>
                </div>
            </div>
        </div>
    );
}
