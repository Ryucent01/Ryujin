"use client";

import React, { useState, useEffect } from "react";
import Sidebar from "@/components/Sidebar";
import Header from "@/components/Header";
import { useAuth, useUser } from "@clerk/nextjs";
import { Copy, Key, ShieldCheck, RefreshCw, Terminal } from "lucide-react";
import { useSearchParams } from "next/navigation";

export default function SettingsPage() {
    const { getToken } = useAuth();
    const { user } = useUser();
    const searchParams = useSearchParams();
    const [token, setToken] = useState<string>("");
    const [isGenerating, setIsGenerating] = useState(false);
    const [copied, setCopied] = useState(false);
    const [status, setStatus] = useState<string>("");

    // Auto-link Telegram ID if coming from /login link
    useEffect(() => {
        const tid = searchParams.get("tid");
        if (tid && user) {
            const linkTelegram = async () => {
                setStatus("Linking Telegram identity...");
                try {
                    const sessionToken = await getToken();
                    const response = await fetch("http://localhost:4003/api/link-telegram", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            clerkToken: sessionToken,
                            telegramId: tid
                        })
                    });
                    const data = await response.json();
                    if (data.success) {
                        setStatus("Success: Telegram account linked!");
                    } else {
                        throw new Error(data.error || "Failed to link Telegram.");
                    }
                } catch (err: any) {
                    console.error("[Ryujin] Telegram Link Error:", err);
                    setStatus(`Link Error: ${err.message}`);
                }
            };
            linkTelegram();
        }
    }, [searchParams, user, getToken]);

    const handleGenerateToken = async () => {
        setIsGenerating(true);
        setStatus("Generating Permanent Pairing Key...");
        console.log("[Ryujin] Creating Persistent Device Identity...");
        try {
            // 1. Get a fresh session token from Clerk to authorize the request
            const sessionToken = await getToken();
            if (!sessionToken) throw new Error("Please sign in to pair a device.");

            // 2. Generate a fresh UUID for the permanent pairing key
            const pairingKey = `ryu_${crypto.randomUUID().replace(/-/g, '')}`;

            // 3. Register this key with the Bouncer
            const response = await fetch("http://localhost:4003/api/pair-device", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    clerkToken: sessionToken,
                    pairingKey: pairingKey
                })
            });

            const data = await response.json();

            if (data.success) {
                console.log("[Ryujin] Permanent Key Linked Successfully.");
                setToken(pairingKey);
                setStatus("Success: Permanent Pairing Key Linked.");
            } else {
                throw new Error(data.error || "Failed to link key with Bouncer.");
            }
        } catch (err: any) {
            console.error("[Ryujin] Exception during pairing:", err);
            setStatus(`Error: ${err.message || "Unknown error"}`);
        } finally {
            setIsGenerating(false);
        }
    };

    const copyToClipboard = () => {
        navigator.clipboard.writeText(token);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div className="flex min-h-screen bg-[var(--color-background)]">
            <Sidebar />
            <div className="flex-1 ml-64 flex flex-col">
                <Header />

                <main className="flex-1 p-8 overflow-y-auto">
                    <div className="max-w-4xl mx-auto space-y-8">
                        <div>
                            <h1 className="text-3xl font-bold text-white tracking-tight mb-2">Security & Pairing</h1>
                            <p className="text-zinc-400 text-sm">Manage your industrial agent identity and secure device tunnels.</p>
                        </div>

                        {/* Pairing Device Section */}
                        <div className="glass-panel p-8 rounded-3xl border border-white/10 relative overflow-hidden">
                            <div className="absolute top-0 right-0 p-8 opacity-10">
                                <ShieldCheck className="w-32 h-32 text-[var(--color-accent)]" />
                            </div>

                            <div className="relative z-10 space-y-6">
                                <div className="flex items-center gap-4">
                                    <div className="p-3 rounded-2xl bg-[var(--color-accent)]/20 border border-[var(--color-accent)]/30">
                                        <Key className="w-6 h-6 text-[var(--color-accent)]" />
                                    </div>
                                    <div>
                                        <h2 className="text-xl font-bold text-white">Device Pairing</h2>
                                        <p className="text-zinc-500 text-sm">Link your physical PC to your Ryujin cloud account.</p>
                                    </div>
                                </div>

                                <div className="space-y-4 max-w-2xl text-zinc-300 text-sm leading-relaxed">
                                    <p>To establish a secure tunnel, your local agent requires a **Permanent Pairing Key**. This key identifies your machine to our Bouncer server and ensures all Telegram commands are routed exclusively to your hardware.</p>
                                    <div className="bg-black/40 rounded-xl p-4 border border-white/5 space-y-2">
                                        <div className="flex items-center gap-2 text-[var(--color-accent)] font-semibold text-xs uppercase tracking-wider">
                                            <Terminal className="w-3 h-3" />
                                            <span>Installation Guide</span>
                                        </div>
                                        <ol className="list-decimal list-inside space-y-2 text-zinc-400">
                                            <li>Generate a Permanent Pairing Key below.</li>
                                            <li>Open <code className="text-white">.env.local</code> in your local Ryujin directory.</li>
                                            <li>Add <code className="text-white">RYUJIN_PAIRING_KEY=...</code></li>
                                            <li>Restart your agent using <code className="text-white">.\StartRyujin.bat</code>.</li>
                                        </ol>
                                    </div>
                                </div>

                                <div className="pt-4 flex flex-col gap-4">
                                    {token ? (
                                        <div className="space-y-4 animate-in fade-in slide-in-from-bottom-2 duration-500">
                                            <div className="relative">
                                                <input
                                                    type="password"
                                                    value={token}
                                                    readOnly
                                                    className="w-full bg-black/60 border border-white/10 rounded-xl px-4 py-4 text-sm font-mono text-zinc-300 focus:outline-none pr-24"
                                                />
                                                <button
                                                    onClick={copyToClipboard}
                                                    className="absolute right-2 top-2 bottom-2 px-4 bg-white/10 hover:bg-white/20 text-white rounded-lg transition-all flex items-center gap-2 text-xs font-medium border border-white/5"
                                                >
                                                    {copied ? <RefreshCw className="w-3 h-3 animate-spin" /> : <Copy className="w-3 h-3" />}
                                                    {copied ? "Copied!" : "Copy"}
                                                </button>
                                            </div>
                                            <p className="text-[10px] text-zinc-600 italic">This is a Permanent Pairing Key. Configure it once in your .env.local to stay linked indefinitely.</p>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-4">
                                            <button
                                                onClick={handleGenerateToken}
                                                disabled={isGenerating}
                                                className="px-8 py-3 bg-[var(--color-accent)] hover:bg-[var(--color-accent-hover)] text-white font-bold rounded-xl transition-all shadow-[0_0_20px_rgba(255,69,0,0.3)] disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                                            >
                                                {isGenerating && <RefreshCw className="w-4 h-4 animate-spin" />}
                                                {isGenerating ? "Authorizing with Clerk..." : "Generate Permanent Pairing Key"}
                                            </button>

                                            {status && (
                                                <p className={`text-xs font-medium animate-in fade-in duration-300 ${status.startsWith("Error") ? "text-red-400" : "text-[var(--color-accent)]"
                                                    }`}>
                                                    {status}
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Account Info Section */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                            <div className="glass-panel p-6 rounded-2xl border border-white/10 flex items-center gap-4">
                                <div className="w-12 h-12 rounded-full overflow-hidden border border-white/10">
                                    <img src={user?.imageUrl} alt="Avatar" className="w-full h-full object-cover" />
                                </div>
                                <div>
                                    <p className="text-white font-semibold">{user?.fullName || "Agent Operator"}</p>
                                    <p className="text-xs text-zinc-500">{user?.primaryEmailAddress?.emailAddress}</p>
                                </div>
                            </div>
                        </div>
                    </div>
                </main>
            </div>
        </div>
    );
}
