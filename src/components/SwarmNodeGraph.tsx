"use client";

import React, { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Bot, Truck, Wrench, ShieldCheck, Database, Network } from "lucide-react";
import clsx from "clsx";

// Types for our graph
type NodeInfo = {
    id: string;
    label: string;
    icon: React.ElementType;
    x: number; // Percentage 0-100
    y: number; // Percentage 0-100
    color: string;
    status: "idle" | "active" | "processing" | "offline";
    details: string;
};

type ConnectionInfo = {
    source: string;
    target: string;
    active: boolean;
};

const NODES: NodeInfo[] = [
    { id: "core", label: "Ryujin Command Core", icon: Bot, x: 50, y: 50, color: "var(--color-accent)", status: "active", details: "Main Orchestrator" },
    { id: "supply", label: "Supply Chain Agent", icon: Truck, x: 20, y: 20, color: "#3b82f6", status: "idle", details: "Inventory & Logistics" },
    { id: "maintenance", label: "Maintenance Agent", icon: Wrench, x: 80, y: 20, color: "#eab308", status: "processing", details: "Equipment Diagnostics" },
    { id: "qa", label: "Quality Assurance", icon: ShieldCheck, x: 80, y: 80, color: "#22c55e", status: "idle", details: "Defect Analysis" },
    { id: "erp", label: "SAP / ERP Gateway", icon: Database, x: 20, y: 80, color: "#a855f7", status: "active", details: "System of Record" },
];

const INITIAL_CONNECTIONS: ConnectionInfo[] = [
    { source: "core", target: "supply", active: false },
    { source: "core", target: "maintenance", active: true },
    { source: "core", target: "qa", active: false },
    { source: "core", target: "erp", active: true },
    { source: "supply", target: "erp", active: false },
];

export default function SwarmNodeGraph() {
    const [connections, setConnections] = useState<ConnectionInfo[]>(INITIAL_CONNECTIONS);
    const [nodes, setNodes] = useState<NodeInfo[]>(NODES);

    // Simulate swarm activity
    useEffect(() => {
        const interval = setInterval(() => {
            // Randomly activate connections
            setConnections((prev) =>
                prev.map((conn) => ({
                    ...conn,
                    active: Math.random() > 0.6,
                }))
            );

            // Randomly update node statuses
            setNodes((prev) =>
                prev.map((node) => {
                    if (node.id === "core") return node; // Core is always active
                    const statuses: NodeInfo["status"][] = ["idle", "active", "processing"];
                    const randomStatus = statuses[Math.floor(Math.random() * statuses.length)];
                    return { ...node, status: randomStatus };
                })
            );
        }, 3000);

        return () => clearInterval(interval);
    }, []);

    const getNodeCoordinates = (x: number, y: number) => {
        return {
            left: `${x}%`,
            top: `${y}%`,
            transform: "translate(-50%, -50%)",
        };
    };

    return (
        <div className="relative w-full h-full bg-black/40 rounded-2xl border border-[#ffffff10] overflow-hidden">
            {/* Background Grid */}
            <div className="absolute inset-0 bg-[url('/grid.svg')] opacity-10" style={{ backgroundSize: '40px 40px' }} />

            {/* SVG Connections Layer */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none">
                {connections.map((conn, idx) => {
                    const sourceNode = nodes.find((n) => n.id === conn.source);
                    const targetNode = nodes.find((n) => n.id === conn.target);
                    if (!sourceNode || !targetNode) return null;

                    return (
                        <g key={`${conn.source}-${conn.target}`}>
                            {/* Base Line */}
                            <line
                                x1={`${sourceNode.x}%`}
                                y1={`${sourceNode.y}%`}
                                x2={`${targetNode.x}%`}
                                y2={`${targetNode.y}%`}
                                stroke="#ffffff20"
                                strokeWidth="2"
                                strokeDasharray="4 4"
                            />
                            {/* Active Animated Data Flow */}
                            {conn.active && (
                                <motion.line
                                    x1={`${sourceNode.x}%`}
                                    y1={`${sourceNode.y}%`}
                                    x2={`${targetNode.x}%`}
                                    y2={`${targetNode.y}%`}
                                    stroke={sourceNode.color}
                                    strokeWidth="3"
                                    initial={{ strokeDasharray: "0 100", strokeDashoffset: 100 }}
                                    animate={{ strokeDasharray: "10 20", strokeDashoffset: [100, 0] }}
                                    transition={{ duration: 1.5, repeat: Infinity, ease: "linear" }}
                                    style={{ filter: `drop-shadow(0 0 8px ${sourceNode.color})` }}
                                />
                            )}
                        </g>
                    );
                })}
            </svg>

            {/* Nodes Layer */}
            {nodes.map((node) => {
                const Icon = node.icon;
                const isCore = node.id === "core";

                return (
                    <motion.div
                        key={node.id}
                        className="absolute flex flex-col items-center justify-center p-4"
                        style={getNodeCoordinates(node.x, node.y)}
                        initial={{ scale: 0, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        transition={{ duration: 0.5, type: "spring", stiffness: 100 }}
                    >
                        {/* Node Pulse Effect for processing state */}
                        {node.status === "processing" && (
                            <motion.div
                                className="absolute w-full h-full rounded-full border-2"
                                style={{ borderColor: node.color }}
                                animate={{ scale: [1, 1.5], opacity: [0.8, 0] }}
                                transition={{ duration: 1.5, repeat: Infinity }}
                            />
                        )}

                        <div
                            className={clsx(
                                "flex items-center justify-center rounded-full border glass z-10 relative cursor-pointer hover:scale-110 transition-transform",
                                isCore ? "w-20 h-20" : "w-16 h-16",
                                node.status === "offline" ? "opacity-50 grayscale" : ""
                            )}
                            style={{
                                borderColor: `${node.color}50`,
                                backgroundColor: `${node.color}10`,
                                boxShadow: node.status !== "idle" ? `0 0 20px ${node.color}30` : 'none'
                            }}
                        >
                            <Icon
                                className={clsx(
                                    isCore ? "w-10 h-10" : "w-8 h-8",
                                    node.status === "processing" ? "animate-pulse" : ""
                                )}
                                style={{ color: node.color }}
                            />

                            {/* Status Indicator Micro-Badge */}
                            <div
                                className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full border-2 border-black"
                                style={{
                                    backgroundColor:
                                        node.status === "active" ? "#22c55e" :
                                            node.status === "processing" ? "#eab308" :
                                                node.status === "offline" ? "#ef4444" : "#6b7280"
                                }}
                            />
                        </div>

                        {/* Node Label */}
                        <div className="mt-3 text-center z-10 bg-black/60 px-3 py-1.5 rounded-lg border border-[#ffffff10] backdrop-blur-md">
                            <p className="font-bold text-white whitespace-nowrap text-sm">{node.label}</p>
                            <p className="text-[10px] text-zinc-400 uppercase tracking-wider mt-0.5">{node.status}</p>
                        </div>
                    </motion.div>
                );
            })}
        </div>
    );
}
