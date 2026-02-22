"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import Image from "next/image";
import {
    Box,
    Settings,
    Activity,
    Cpu,
    Workflow,
    Bot,
    Truck,
    User
} from "lucide-react";
import clsx from "clsx";
import { UserButton, useUser, SignedIn } from "@clerk/nextjs";

const navItems = [
    { name: "Overview", icon: Activity, path: "/overview" },
    { name: "Supply Chain", icon: Truck, path: "/" },
    { name: "ERP Integrations", icon: Workflow, path: "/integrations" },
    { name: "Maintenance", icon: Box, path: "/maintenance" },
    { name: "Agent Swarm", icon: Bot, path: "/swarm" },
    { name: "Core Settings", icon: Settings, path: "/settings" },
];

export default function Sidebar() {
    const pathname = usePathname();

    return (
        <aside className="w-64 h-screen glass border-r border-[#ffffff10] flex flex-col fixed left-0 top-0 z-50">
            <div className="h-24 flex items-center px-6 border-b border-[#ffffff10]">
                <div className="flex items-center gap-3">
                    <Image
                        src="/trans_logo.png"
                        alt="Ryucent Logo"
                        width={48}
                        height={48}
                        className="w-12 h-12 object-contain"
                    />
                    <div className="flex flex-col justify-center">
                        <span className="font-bold text-2xl tracking-wider text-white leading-none">
                            RYUJIN
                        </span>
                        <span className="text-[10px] text-zinc-400 tracking-widest uppercase mt-0.5 font-medium">
                            by Ryucent
                        </span>
                    </div>
                </div>
            </div>

            <nav className="flex-1 px-4 py-8 flex flex-col gap-2">
                {navItems.map((item) => {
                    const Icon = item.icon;
                    // Exact match for home, startsWith for others to keep active state on sub-pages
                    const isActive = item.path === "/"
                        ? pathname === item.path
                        : pathname.startsWith(item.path);

                    return (
                        <Link
                            href={item.path}
                            key={item.name}
                            className={clsx(
                                "flex items-center gap-3 px-4 py-3 rounded-xl transition-all duration-300 w-full text-left",
                                isActive
                                    ? "bg-[var(--color-accent)]/20 text-[var(--color-accent)] border border-[var(--color-accent)]/30 shadow-[0_0_15px_rgba(255,69,0,0.1)]"
                                    : "text-zinc-400 hover:text-white hover:bg-white/5 border border-transparent"
                            )}
                        >
                            <Icon className="w-5 h-5" />
                            <span className="font-medium text-sm">{item.name}</span>
                        </Link>
                    );
                })}
            </nav>

            <div className="p-4 border-t border-[#ffffff10]">
                <SignedIn>
                    <div className="bg-white/5 rounded-xl p-4 border border-white/5 flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                            <UserButton
                                appearance={{
                                    elements: {
                                        userButtonAvatarBox: "w-10 h-10 border border-white/10"
                                    }
                                }}
                            />
                            <div className="flex flex-col">
                                <p className="text-xs text-zinc-500 font-medium">Active Account</p>
                                <p className="text-sm text-white font-semibold truncate max-w-[100px]">Agent Owner</p>
                            </div>
                        </div>
                    </div>
                </SignedIn>

                <div className="bg-black/50 rounded-xl p-4 border border-[#ffffff05] flex items-center gap-3">
                    <div className="relative">
                        <div className="w-2 h-2 rounded-full bg-green-500 absolute -bottom-0.5 -right-0.5 shadow-[0_0_10px_#22c55e]"></div>
                        <Bot className="w-8 h-8 text-zinc-400" />
                    </div>
                    <div>
                        <p className="text-xs text-zinc-500 font-medium">Core Status</p>
                        <p className="text-sm text-green-400 font-semibold tracking-wide">CONNECTED</p>
                    </div>
                </div>
            </div>
        </aside>
    );
}
