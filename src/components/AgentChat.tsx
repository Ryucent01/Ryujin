import React, { useRef, useEffect } from "react";
import { Message } from "ai";
import { Send, Bot, User, Loader2, AlertTriangle, Workflow } from "lucide-react";
import clsx from "clsx";

interface AgentChatProps {
    messages: Message[];
    input: string;
    handleInputChange: (e: React.ChangeEvent<HTMLInputElement> | React.ChangeEvent<HTMLTextAreaElement>) => void;
    handleSubmit: (e: React.FormEvent<HTMLFormElement>) => void;
    isLoading: boolean;
}

export default function AgentChat({
    messages,
    input,
    handleInputChange,
    handleSubmit,
    isLoading
}: AgentChatProps) {
    const messagesEndRef = useRef<HTMLDivElement>(null);

    // Auto-scroll to bottom of chat
    useEffect(() => {
        messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }, [messages]);

    return (
        <div className="glass-panel rounded-2xl flex flex-col h-[500px] border border-[#ffffff10] overflow-hidden">
            {/* Chat Header */}
            <div className="px-6 py-4 border-b border-[#ffffff10] bg-black/40 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <Bot className="w-6 h-6 text-[var(--color-accent)]" />
                    <div>
                        <h2 className="font-bold text-white tracking-wide leading-none">Ryujin Command Core</h2>
                        <p className="text-xs text-zinc-400 mt-1">Autonomous Operations</p>
                    </div>
                </div>
                {isLoading && (
                    <div className="flex items-center gap-2 text-[var(--color-accent)] text-sm font-medium animate-pulse">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Processing
                    </div>
                )}
            </div>

            {/* Messages Window */}
            <div className="flex-1 overflow-y-auto p-6 flex flex-col gap-6">
                {messages.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-zinc-500 text-center space-y-4">
                        <Workflow className="w-12 h-12 opacity-50" />
                        <p className="max-w-[250px]">
                            Ryujin Agent is standing by. Issue a command to query inventory or manage supply chain logistics.
                        </p>
                    </div>
                ) : (
                    messages.map((m: Message) => (
                        <div
                            key={m.id}
                            className={clsx(
                                "flex gap-4 max-w-[85%]",
                                m.role === "user" ? "ml-auto flex-row-reverse" : "mr-auto"
                            )}
                        >
                            <div
                                className={clsx(
                                    "w-8 h-8 rounded-full flex items-center justify-center shrink-0 border",
                                    m.role === "user"
                                        ? "bg-zinc-800 border-zinc-700 text-zinc-300"
                                        : "bg-[var(--color-accent)]/20 border-[var(--color-accent)]/50 text-[var(--color-accent)]"
                                )}
                            >
                                {m.role === "user" ? <User className="w-4 h-4" /> : <Bot className="w-4 h-4" />}
                            </div>

                            <div className={clsx(
                                "p-4 rounded-xl leading-relaxed whitespace-pre-wrap font-medium text-sm border",
                                m.role === "user"
                                    ? "bg-zinc-800/80 border-[#ffffff10] text-zinc-200"
                                    : "bg-black/60 border border-[#ffffff10] text-zinc-300 shadow-[0_4px_20px_rgba(0,0,0,0.5)]"
                            )}>
                                {m.content}

                                {/* Render Tool Calls visually */}
                                {m.toolInvocations?.map((toolInvocation) => {
                                    const toolCallId = toolInvocation.toolCallId;
                                    if (toolInvocation.state === 'result') {
                                        return (
                                            <div key={toolCallId} className="mt-3 p-3 bg-[var(--color-accent)]/10 border border-[var(--color-accent)]/20 rounded-lg text-xs font-mono">
                                                <div className="flex items-center gap-2 text-[var(--color-accent)] mb-1 font-bold">
                                                    <Workflow className="w-3 h-3" />
                                                    Ryujin Tool Use: {toolInvocation.toolName}
                                                </div>
                                                <pre className="overflow-x-auto text-zinc-400">
                                                    {JSON.stringify(toolInvocation.result, null, 2)}
                                                </pre>
                                            </div>
                                        )
                                    }
                                    return (
                                        <div key={toolCallId} className="mt-3 p-3 bg-zinc-800/50 border border-zinc-700 rounded-lg text-xs font-mono animate-pulse">
                                            Calling {toolInvocation.toolName}...
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))
                )}
                <div ref={messagesEndRef} />
            </div>

            {/* Input Area */}
            <div className="p-4 border-t border-[#ffffff10] bg-black/60 relative">
                <form onSubmit={handleSubmit} className="relative flex items-center max-w-4xl mx-auto">
                    <input
                        value={input}
                        onChange={handleInputChange}
                        placeholder="e.g. Check inventory for material MTRL-1029..."
                        className="w-full bg-zinc-900/80 border border-zinc-800 text-white rounded-full py-4 pl-6 pr-14 focus:outline-none focus:ring-1 focus:ring-[var(--color-accent)]/50 transition-all font-medium placeholder:text-zinc-600"
                        disabled={isLoading}
                    />
                    <button
                        type="submit"
                        disabled={isLoading || !input.trim()}
                        className="absolute right-2 p-2.5 bg-[var(--color-accent)] text-white rounded-full hover:bg-[#ff5500] disabled:opacity-50 disabled:hover:bg-[var(--color-accent)] transition-colors shadow-[0_0_15px_rgba(255,69,0,0.3)]"
                    >
                        <Send className="w-4 h-4" />
                    </button>
                </form>
            </div>
        </div>
    );
}
