import { NextResponse } from "next/server";
import os from "os";

export async function GET() {
    // Basic CPU load calculation (1-minute average)
    const cpus = os.cpus();
    const loadAvg = os.loadavg()[0]; // 1 min load avg
    const cpuUsage = Math.min(Math.round((loadAvg / cpus.length) * 100), 100);

    // Memory calculation
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const memUsage = Math.round((usedMem / totalMem) * 100);

    // Uptime and other metrics
    const uptime = os.uptime();

    return NextResponse.json({
        cpu: cpuUsage,
        memory: memUsage,
        activeAgents: 4, // Swarm count
        uptime: Math.floor(uptime / 3600) + "h " + Math.floor((uptime % 3600) / 60) + "m",
        timestamp: new Date().toISOString()
    });
}
