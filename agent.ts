import { io } from "socket.io-client";
import { generateText, tool } from "ai";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { z } from "zod";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";
import dotenv from "dotenv";
import dgram from "dgram";

// Mocking imports that normally rely on Next.js aliases for this standalone script
import { addReminder, getReminders, markReminderCompleted } from "./src/lib/reminders";
import { runQuery } from "./src/lib/db";
import { generateCSVReport, generatePDFReport } from "./src/lib/reports";

dotenv.config({ path: ".env.local", override: true });

console.log("[Ryujin] Startup Environment Check (Force Reload):");
console.log(`- Permanent Pairing Key Present: ${"RYUJIN_PAIRING_KEY" in process.env}`);
if (process.env.RYUJIN_PAIRING_KEY) {
    console.log(`- Persistent Pairing Key detected (ID: ${process.env.RYUJIN_PAIRING_KEY.substring(0, 8)}...)`);
} else if (process.env.CLERK_AUTH_TOKEN) {
    console.log(`- Temporary Session Token detected (Length: ${process.env.CLERK_AUTH_TOKEN.length})`);
    console.warn("- WARNING: Using temporary session token. It will expire soon!");
} else {
    console.warn("- WARNING: No authentication credentials found!");
}

const PERSONAL_KB_PATH = path.resolve(process.cwd(), "personal_kb");

const execAsync = promisify(exec);

// --- Phase 11: Dynamic Skills Loading ---
const SKILLS_DIR = path.resolve(process.cwd(), "src", "skills");
let dynamicSkills: any = {};

async function loadDynamicSkills() {
    dynamicSkills = {};
    try {
        const url = await import("url");
        await fs.mkdir(SKILLS_DIR, { recursive: true });
        const files = await fs.readdir(SKILLS_DIR);
        for (const file of files) {
            if (file.endsWith(".ts")) {
                const skillName = path.basename(file, ".ts");
                const timestamp = Date.now();
                const fileUrl = url.pathToFileURL(path.join(SKILLS_DIR, file)).href + "?t=" + timestamp;
                try {
                    const skill = await import(fileUrl);
                    dynamicSkills = { ...dynamicSkills, ...skill.default || skill };
                    console.log(`[✓] Skill Loaded: ${skillName}`);
                } catch (err: any) {
                    console.error(`[!] Failed to load skill ${skillName}:`, err.message);
                }
            }
        }
    } catch (e) {
        console.error("[SKILLS] Failed to load dynamic skills:", e);
    }
}
loadDynamicSkills();

// --- Phase 8 SaaS Pivot: WebSocket Connection ---
const bouncerUrl = process.env.BOUNCER_URL || "http://localhost:4003";
let ownerId = process.env.RYUJIN_OWNER_ID || "923374863"; // The User ID for this Agent

const socket = io(bouncerUrl);

// Proxy object to mimic the old 'bot' methods and redirect them over Socket.io
const bot = {
    sendMessage: async (chatId: number, text: string, options?: any) => {
        socket.emit("send_telegram_reply", { chatId, text });
    },
    sendPhoto: async (chatId: number, photoLocalPathOrBuffer: string | Buffer, options?: any) => {
        try {
            const fsSync = require("fs");
            let buffer: Buffer;
            if (typeof photoLocalPathOrBuffer === "string") {
                buffer = fsSync.readFileSync(photoLocalPathOrBuffer);
            } else {
                buffer = photoLocalPathOrBuffer;
            }
            socket.emit("send_telegram_photo", {
                chatId,
                photoBuffer: buffer.toString('base64'),
                caption: options?.caption || ""
            });
        } catch (e) { console.error("Failed to read photo", e); }
    },
    sendDocument: async (chatId: number, docLocalPath: string, options?: any) => {
        try {
            const fsSync = require("fs");
            console.log(`[BOT] Attempting to send document: ${docLocalPath}`);
            const buffer = fsSync.readFileSync(docLocalPath);
            const filename = path.basename(docLocalPath);
            socket.emit("send_telegram_document", {
                chatId,
                documentBuffer: buffer.toString('base64'),
                caption: options?.caption || "",
                filename
            });
            console.log(`[BOT] Document emitted to Cloud: ${filename}`);
        } catch (e: any) {
            console.error(`[BOT] Failed to read/send document ${docLocalPath}:`, e.message);
            socket.emit("send_telegram_reply", {
                chatId,
                text: `❌ *Ryujin error:* Failed to read file \`${path.basename(docLocalPath)}\` for delivery: ${e.message}`
            });
        }
    },
    sendChatAction: (chatId: number, action: string) => {
        // Ignored for WebSocket MVP to reduce traffic
    }
};

const sessions = new Map<number, any[]>();
let lastActivityTime: number = Date.now();
let currentEcoMode: boolean = false;
let sentinelMode: "passive" | "active" = "passive";
let securityArmed: boolean = false;
let lastAnomalyTime: number = 0;
let insomniaMode: boolean = false;
let insomniaInterval: NodeJS.Timeout | null = null;

// Global interval references for Eco-Mode management
let telemetryInterval: NodeJS.Timeout | null = null;
let subconsciousInterval: NodeJS.Timeout | null = null;
let sentinelInterval: NodeJS.Timeout | null = null;
let securityInterval: NodeJS.Timeout | null = null;

// Global helper to send a single pulse
const sendTelemetryPulse = () => {
    if (socket && socket.connected) {
        const load = os.loadavg()[0];
        const freeMem = os.freemem() / 1024 / 1024 / 1024;
        const totalMem = os.totalmem() / 1024 / 1024 / 1024;
        const memUsage = ((totalMem - freeMem) / totalMem) * 100;

        socket.emit("system_telemetry", {
            userId: ownerId,
            cpuLoad: load.toFixed(2),
            memUsage: memUsage.toFixed(1),
            sentinelMode: sentinelMode,
            hostname: os.hostname(),
            platform: os.platform(),
            ecoMode: currentEcoMode,
            timestamp: Date.now()
        });
    }
};

console.log("=========================================");
console.log("🐉 Ryujin Desktop Agent Active!");
console.log(`Connecting to SaaS Orchestrator at ${bouncerUrl}...`);
console.log("=========================================");

socket.on("connect", () => {
    console.log(`[+] Connected to Orchestrator (${socket.id})`);

    // Diagnostic log
    console.log("[DEBUG] Raw CLERK_AUTH_TOKEN from env:", process.env.CLERK_AUTH_TOKEN ? "FOUND" : "MISSING");
    if (process.env.CLERK_AUTH_TOKEN) {
        console.log(`[DEBUG] Token prefix: ${process.env.CLERK_AUTH_TOKEN.substring(0, 10)}...`);
    }

    // Read token dynamically on each connect attempt
    const clerkToken = process.env.CLERK_AUTH_TOKEN;

    if (!clerkToken) {
        console.warn("[!] No CLERK_AUTH_TOKEN found in .env.local.");
        console.warn("[!] Please visit the Ryujin Dashboard to generate a Pairing Token.");
    } else {
        console.log(`[✓] Auth Token detected: ${clerkToken.substring(0, 5)}...${clerkToken.substring(clerkToken.length - 5)}`);
    }

    socket.emit("register_agent", {
        userId: ownerId,
        clerkToken: clerkToken,
        pairingKey: process.env.RYUJIN_PAIRING_KEY,
        telegramUserId: ownerId
    });
});

socket.on("registration_success", (data: any) => {
    console.log(`[✓] Agent registered with User Account (${data.userId}). Ready to receive commands.`);
    // Sync the local ownerId with the official ID from the Bouncer
    if (data.userId) {
        ownerId = data.userId;
    }
    // Send an immediate telemetry pulse to tell the Bouncer we are alive
    sendTelemetryPulse();
});

socket.on("registration_error", (data: any) => {
    console.error(`[✖] Registration Failed: ${data.message}`);
    console.error(`[!] Please update your CLERK_AUTH_TOKEN in .env.local`);
});

socket.on("execute_command", (data: any) => {
    const { chatId, text, photoBuffer, deliveryId } = data;
    console.log(`[<-] Received command from Cloud: "${text}" ${photoBuffer ? "[with Photo]" : ""}`);

    // Phase 12: Acknowledge backlog receipt to prevent message loss
    if (deliveryId) {
        console.log(`[✓] Acknowledging backlog delivery for ID: ${deliveryId}`);
        socket.emit("backlog_ack", { deliveryId });
    }

    // Phase 12: Reset Eco-Mode on activity
    lastActivityTime = Date.now();
    if (currentEcoMode) {
        console.log("[ECO] Activity detected! Waking system to Performance Mode.");
        if (typeof adjustSystemRhythms === 'function') {
            adjustSystemRhythms("performance");
        }
    }

    let imageUint8: Uint8Array | undefined = undefined;
    if (photoBuffer) {
        imageUint8 = new Uint8Array(Buffer.from(photoBuffer, 'base64'));
    }

    processUserMessage(chatId, text, imageUint8);
});

// Phase 10: Swarm Intelligence - Peer Delegation Listener
socket.on("peer_delegation", async (data: any) => {
    const { sourceHostname, task, timestamp } = data;
    console.log(`[SWARM] Receiving delegation from ${sourceHostname}: "${task}"`);

    const targetChatId = parseInt(ownerId);
    if (!isNaN(targetChatId)) {
        await bot.sendMessage(targetChatId, `🐝 **SWARM DELEGATION: ${sourceHostname}**\n\nI've been asked by another node to perform a task:\n> "${task}"\n\n*Processing...*`, { parse_mode: "Markdown" });

        // Execute the delegated task via handleMessage (or processUserMessage)
        // handleLocalCommands first, then full AI if needed
        const handled = await handleLocalCommands(targetChatId, `(DELEGATED BY ${sourceHostname}) ${task}`);
        if (!handled) {
            await processUserMessage(targetChatId, `(DELEGATED BY ${sourceHostname}) ${task}`);
        }
    }
});


// Ensure Personal KB directory exists (Phase 6.1)
try {
    const fsSync = require("fs");
    if (!fsSync.existsSync(PERSONAL_KB_PATH)) {
        fsSync.mkdirSync(PERSONAL_KB_PATH, { recursive: true });
    }
} catch (e) { }

/**
 * PHASE 9: Advanced Sentinel - System Intelligence
 * Performs deep diagnostics and process triage.
 */
async function getTopProcesses() {
    // Get top 5 CPU & Memory consumers using PowerShell
    const ps = `Get-Process | Sort-Object CPU -Descending | Select-Object -First 5 -Property Name, CPU, WorkingSet64 | ForEach-Object { @{Name=$_.Name; CPU=[math]::round($_.CPU, 1); RAM=[math]::round($_.WorkingSet64 / 1MB, 1)} | ConvertTo-Json -Compress }`;
    try {
        const { stdout } = await execAsync(`powershell -Command "${ps}"`);
        // Clean up the output - powershell wraps things in newlines
        const lines = stdout.trim().split("\n").filter(l => l.startsWith("{"));
        return lines.map(l => JSON.parse(l));
    } catch (e) {
        console.error("Sentinel failed to fetch processes:", e);
        return [];
    }
}

/**
 * PHASE 9: Hardware Mastery - Wake-on-LAN Relay
 * Sends a Magic Packet (FF*6 + MAC*16) to wake a PC on the local network.
 */
async function wakeDevice(macAddress: string) {
    const cleanMac = macAddress.replace(/[: -]/g, "");
    if (cleanMac.length !== 12) throw new Error("Invalid MAC address format. Expected 12 hex characters.");

    const macBuffer = Buffer.from(cleanMac, "hex");
    const magicPacket = Buffer.alloc(6 + 16 * 6);
    magicPacket.fill(0xff, 0, 6);
    for (let i = 0; i < 16; i++) {
        macBuffer.copy(magicPacket, 6 + i * 6);
    }

    return new Promise<{ success: boolean; message: string }>((resolve, reject) => {
        const client = dgram.createSocket("udp4");
        client.on("error", (err) => {
            client.close();
            reject(err);
        });

        client.bind(() => {
            client.setBroadcast(true);
            // Send to the global broadcast address and common WoL port (9)
            client.send(magicPacket, 0, magicPacket.length, 9, "255.255.255.255", (err) => {
                client.close();
                if (err) reject(err);
                else resolve({ success: true, message: `Magic Packet sent to ${macAddress}` });
            });
        });
    });
}

/**
 * PHASE 7: Economic Intelligence - Local Router
 * Handles simple commands locally to save OpenAI tokens.
 */
async function handleLocalCommands(chatId: number, text: string): Promise<boolean> {
    const t = text.toLowerCase().trim();

    // Command: Lock PC
    if (t === "lock my pc" || t === "lock computer" || t === "/lock") {
        exec("rundll32.exe user32.dll,LockWorkStation");
        await bot.sendMessage(chatId, "🔐 *Ryujin Aegis:* PC successfully locked.", { parse_mode: "Markdown" });
        return true;
    }

    // Command: Volume Control
    if (t.startsWith("/vol ") || t.startsWith("volume ")) {
        const cmd = t.replace("/vol ", "").replace("volume ", "");
        if (cmd === "up") {
            exec('powershell -Command "(new-object -com wscript.shell).SendKeys([char]175)"');
            await bot.sendMessage(chatId, "🔊 Volume Up");
        } else if (cmd === "down") {
            exec('powershell -Command "(new-object -com wscript.shell).SendKeys([char]174)"');
            await bot.sendMessage(chatId, "🔉 Volume Down");
        } else if (cmd === "mute") {
            exec('powershell -Command "(new-object -com wscript.shell).SendKeys([char]173)"');
            await bot.sendMessage(chatId, "🔇 Mute Toggled");
        }
        return true;
    }

    // Command: App Launcher (Smart Discovery)
    if (t.startsWith("/app ") || t.startsWith("open ")) {
        const appName = t.replace("/app ", "").replace("open ", "").trim();
        const appExe = appName.toLowerCase().endsWith(".exe") ? appName : `${appName}.exe`;

        // Complex PowerShell discovery: Check Registry App Paths, then Start Menu lnk files, then fall back to explorer
        const psDiscovery = `
            $name = "${appName}";
            $exe = "${appExe}";
            # 1. Check Registry App Paths
            $regPath = "HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\$exe";
            if (Test-Path $regPath) {
                $path = (Get-ItemProperty $regPath).'(default)';
                if ($path) { start "$path"; exit 0 }
            }
            # 2. Search Start Menu for Shortcuts
            $shortcuts = Get-ChildItem -Path "$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\*", "$env:AppData\\Microsoft\\Windows\\Start Menu\\Programs\\*" -Include "*$name*.lnk" -Recurse -ErrorAction SilentlyContinue;
            if ($shortcuts) {
                explorer $shortcuts[0].FullName;
                exit 0;
            }
            # 3. Fallback to raw explorer (for things in PATH)
            explorer "$name";
        `;

        await bot.sendMessage(chatId, `🔍 *Ryujin Aegis:* Searching for \`${appName}\`...`, { parse_mode: "Markdown" });
        exec(`powershell -Command "${psDiscovery.replace(/\n/g, " ")}"`, (err) => {
            if (err) {
                bot.sendMessage(chatId, `❌ *Ryujin Aegis:* Could not find or launch \`${appName}\`. If it's a game, try opening the launcher first (e.g., /app "Riot Client").`, { parse_mode: "Markdown" });
            }
        });
        return true;
    }

    // Command: System Vitals (Extended)
    if (t === "/battery" || t === "battery status") {
        try {
            const { stdout } = await execAsync('powershell -Command "Get-CimInstance -ClassName Win32_Battery | Select-Object -Property EstimatedChargeRemaining, BatteryStatus"');
            await bot.sendMessage(chatId, `🔋 *Battery Status:*\n\`\`\`\n${stdout.trim() || "Battery info not available (Desktop?)"}\n\`\`\``, { parse_mode: "Markdown" });
        } catch (e) {
            await bot.sendMessage(chatId, "🔋 Battery info not available.");
        }
        return true;
    }

    if (t === "/disk" || t === "disk space") {
        const { stdout } = await execAsync('powershell -Command "Get-PSDrive C | Select-Object @{Name=\'Free(GB)\';Expression={[math]::round($_.Free/1GB,2)}}, @{Name=\'Used(GB)\';Expression={[math]::round($_.Used/1GB,2)}}"');
        await bot.sendMessage(chatId, `💽 *Disk Space (C:)*\n\`\`\`\n${stdout.trim()}\n\`\`\``, { parse_mode: "Markdown" });
        return true;
    }

    // Command: System Pulse (Guardian Pulse)
    if (t === "pulse check" || t === "system check" || t === "/pulse") {
        const load = os.loadavg()[0];
        const memUsed = (os.totalmem() - os.freemem()) / 1024 / 1024 / 1024;
        const totalMem = os.totalmem() / 1024 / 1024 / 1024;
        const uptime = Math.floor(os.uptime() / 3600);

        await bot.sendMessage(chatId, `🐉 *Ryujin Sentinel Pulse*\n\n📈 *Status:* Healthy\n🖥️ *CPU Load:* ${load.toFixed(2)}\n🧠 *RAM:* ${memUsed.toFixed(2)}GB / ${totalMem.toFixed(2)}GB\n⏳ *Uptime:* ${uptime} hours\n✅ *Action:* No anomalies detected.`, { parse_mode: "Markdown" });
        return true;
    }

    // Command: Screenshot (Native Zero-Token)
    if (t === "/screenshot" || t === "screenshot" || t === "show me my screen") {
        const scDir = path.resolve(process.cwd(), "reports");
        if (!require("fs").existsSync(scDir)) require("fs").mkdirSync(scDir, { recursive: true });

        const scPath = path.join(scDir, `screenshot_${Date.now()}.png`);
        const psScript = `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $S = [System.Windows.Forms.SystemInformation]::VirtualScreen; $B = New-Object System.Drawing.Bitmap($S.Width, $S.Height); $G = [System.Drawing.Graphics]::FromImage($B); $G.CopyFromScreen($S.Left, $S.Top, 0, 0, $B.Size); $B.Save('${scPath}', [System.Drawing.Imaging.ImageFormat]::Png); $G.Dispose(); $B.Dispose();`;

        try {
            await bot.sendMessage(chatId, "📸 Capturing screen...");
            await execAsync(`powershell -Command "${psScript}"`);
            await bot.sendPhoto(chatId, scPath, { caption: "🖥️ *Ryujin Aegis:* Your current desktop view.", parse_mode: "Markdown" });
            return true;
        } catch (e: any) {
            await bot.sendMessage(chatId, `❌ Screenshot failed: ${e.message}`);
            return true;
        }
    }

    // Command: Wake / Stay Awake
    if (t === "/wake" || t === "wake up") {
        // Shakes mouse 1 pixel to wake monitor
        exec('powershell -Command "$p = [System.Windows.Forms.Cursor]::Position; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(($p.X + 1), ($p.Y + 1)); [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($p.X, $p.Y);"');
        await bot.sendMessage(chatId, "👁️ *Ryujin Aegis:* System wake signal sent.");
        return true;
    }

    if (t.startsWith("/wake ") || t.startsWith("wake ")) {
        const mac = t.replace("/wake ", "").replace("wake ", "").trim();
        try {
            await bot.sendMessage(chatId, `🚀 *Ryujin Relay:* Sending Magic Packet to \`${mac}\`...`, { parse_mode: "Markdown" });
            const res = await wakeDevice(mac);
            await bot.sendMessage(chatId, `✅ *Ryujin Relay:* ${res.message}`, { parse_mode: "Markdown" });
        } catch (e: any) {
            await bot.sendMessage(chatId, `❌ *Ryujin Relay:* Failed to send WoL packet: ${e.message}`, { parse_mode: "Markdown" });
        }
        return true;
    }

    if (t === "/stayawake" || t === "stay awake") {
        if (insomniaInterval) {
            clearInterval(insomniaInterval);
            insomniaInterval = null;
            await bot.sendMessage(chatId, "💤 *Insomnia Mode:* OFF. PC will sleep normally.");
        } else {
            insomniaInterval = setInterval(() => {
                exec('powershell -Command "$p = [System.Windows.Forms.Cursor]::Position; [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point(($p.X + 1), ($p.Y + 1)); [System.Windows.Forms.Cursor]::Position = New-Object System.Drawing.Point($p.X, $p.Y);"');
            }, 60000); // Shake every 60 seconds
            await bot.sendMessage(chatId, "☕ *Insomnia Mode:* ON. Ryujin will keep the PC awake.");
        }
        return true;
    }

    // --- AEGIS UTILITY PACK ---

    // Command: File Delivery
    if (t.startsWith("/get ")) {
        const query = t.replace("/get ", "").trim();
        try {
            const files = await fs.readdir(PERSONAL_KB_PATH);
            const match = files.find(f => f.toLowerCase().includes(query.toLowerCase()));
            if (match) {
                const filePath = path.join(PERSONAL_KB_PATH, match);
                await bot.sendDocument(chatId, filePath, { caption: `📁 *Ryujin Aegis:* Found your file: \`${match}\``, parse_mode: "Markdown" });
            } else {
                await bot.sendMessage(chatId, `❌ I couldn't find any file matching \`${query}\` in your personal library.`);
            }
        } catch (e: any) {
            await bot.sendMessage(chatId, `❌ File fetch failed: ${e.message}`);
        }
        return true;
    }

    // Command: Task Manager (Kill)
    if (t.startsWith("/kill ")) {
        const proc = t.replace("/kill ", "").trim();
        try {
            exec(`taskkill /f /im ${proc}.exe`);
            await bot.sendMessage(chatId, `🔪 *Ryujin Aegis:* Attempted to terminate \`${proc}\`.`, { parse_mode: "Markdown" });
        } catch (e: any) {
            await bot.sendMessage(chatId, `❌ Kill failed: ${e.message}`);
        }
        return true;
    }

    // Command: Clipboard
    if (t === "/clip" || t === "remote clipboard") {
        try {
            const { stdout } = await execAsync('powershell -Command "Get-Clipboard"');
            await bot.sendMessage(chatId, `📋 *PC Clipboard:*\n\`\`\`\n${stdout.trim() || "[Empty or non-text content]"}\n\`\`\``, { parse_mode: "Markdown" });
        } catch (e) {
            await bot.sendMessage(chatId, "❌ Could not access clipboard.");
        }
        return true;
    }

    // Command: Quick Note
    if (t.startsWith("/note ")) {
        const note = t.replace("/note ", "").trim();
        const notePath = path.join(PERSONAL_KB_PATH, "notes.md");
        const entry = `\n- [${new Date().toLocaleString()}] ${note}`;
        try {
            const fsSync = require("fs");
            fsSync.appendFileSync(notePath, entry);
            await bot.sendMessage(chatId, "📝 *Aegis Journal:* Thought recorded.");
        } catch (e: any) {
            await bot.sendMessage(chatId, `❌ Note failed: ${e.message}`);
        }
        return true;
    }

    // Command: Network Recon
    if (t === "/net" || t === "scan network") {
        try {
            await bot.sendMessage(chatId, "🌐 Scanning local network...");
            const { stdout } = await execAsync("arp -a");
            await bot.sendMessage(chatId, `🌐 *Active Network Neighbors:*\n\`\`\`\n${stdout.slice(0, 500)}\n\`\`\``, { parse_mode: "Markdown" });
        } catch (e) {
            await bot.sendMessage(chatId, "❌ Network scan failed.");
        }
        return true;
    }

    // Command: System Info
    if (t === "/sys" || t === "system info") {
        try {
            const { stdout } = await execAsync('powershell -Command "Get-ComputerInfo | Select-Object OsName, OsVersion, CsCaption | Format-List; ipconfig | findstr /R /C:IPv4"');
            await bot.sendMessage(chatId, `🖥️ *System Specs:*\n\`\`\`\n${stdout.trim()}\n\`\`\``, { parse_mode: "Markdown" });
        } catch (e) {
            await bot.sendMessage(chatId, "❌ System info retrieval failed.");
        }
        return true;
    }

    // Command: Pure Shell
    if (t.startsWith("/run ")) {
        const cmd = t.replace("/run ", "").trim();
        try {
            const { stdout, stderr } = await execAsync(cmd);
            await bot.sendMessage(chatId, `💻 *Shell Output:*\n\`\`\`\n${stdout.slice(0, 1000) || stderr.slice(0, 1000) || "[No output]"}\n\`\`\``, { parse_mode: "Markdown" });
        } catch (e: any) {
            await bot.sendMessage(chatId, `❌ Command failed: ${e.message}`);
        }
        return true;
    }

    // --- THE RYUJIN PRESENCE (Theater) ---

    // Command: Voice Projection
    if (t.startsWith("/say ")) {
        const phrase = t.replace("/say ", "").trim();
        const ps = `Add-Type -AssemblyName System.Speech; (New-Object System.Speech.Synthesis.SpeechSynthesizer).Speak([string]'${phrase.replace(/'/g, "''")}')`;
        exec(`powershell -Command "${ps}"`);
        await bot.sendMessage(chatId, `🗣️ *Ryujin Presence:* Speaking on host PC...`);
        return true;
    }

    // Command: Visual Popup
    if (t.startsWith("/popup ")) {
        const msg = t.replace("/popup ", "").trim();
        const ps = `Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.MessageBox]::Show('${msg.replace(/'/g, "''")}', 'Ryujin Presence')`;
        exec(`powershell -Command "${ps}"`);
        await bot.sendMessage(chatId, `💬 *Ryujin Presence:* Message displayed on desktop.`);
        return true;
    }

    // Command: Web Projection
    if (t.startsWith("/browse ")) {
        let url = t.replace("/browse ", "").trim();
        if (!url.startsWith("http")) url = "https://" + url;
        exec(`start "" "${url}"`);
        await bot.sendMessage(chatId, `🕸️ *Ryujin Presence:* Launching \`${url}\`...`, { parse_mode: "Markdown" });
        return true;
    }

    // Command: Matrix Mode
    if (t === "/matrix") {
        // cmd /v:on allows !random! to be expanded inside the loop for a real-time effect
        const matrixCmd = 'start "" cmd /v:on /c "color 02 & :loop & echo !random!!random!!random!!random!!random!!random!!random!!random! & goto loop"';
        exec(matrixCmd);
        await bot.sendMessage(chatId, "🎭 *Ryujin Presence:* Matrix Mode engaged. Look at your monitor!");
        return true;
    }

    // Command: Guardian Eye (Snap)
    if (t === "/snap" || t === "take a snap") {
        const scDir = path.resolve(process.cwd(), "reports");
        if (!require("fs").existsSync(scDir)) require("fs").mkdirSync(scDir, { recursive: true });

        const snapPath = path.join(scDir, `snap_${Date.now()}.jpg`);
        try {
            await bot.sendMessage(chatId, "👁️ Capturing Guardian Eye...");
            const NodeWebcam = require("node-webcam");
            const opts = {
                width: 1280,
                height: 720,
                quality: 100,
                delay: 0,
                saveShots: true,
                output: "jpeg",
                device: false,
                callbackReturn: "location",
                verbose: false
            };

            const webcam = NodeWebcam.create(opts);
            webcam.capture(snapPath.replace(".jpg", ""), async (err: any, data: any) => {
                if (err) {
                    console.error("Snap Error:", err);
                    webcam.list(async (list: any) => {
                        const devices = list && list.length > 0 ? list.join(", ") : "None detected";
                        await bot.sendMessage(chatId, `❌ Snap failed: Camera not found or in use.\n📸 *Detected:* ${devices}\n💡 *Tip:* Ensure your webcam is connected and not being used by another app.`);
                    });
                } else {
                    await bot.sendPhoto(chatId, snapPath, { caption: "👁️ *Guardian Eye:* Active monitoring capture.", parse_mode: "Markdown" });
                }
            });
            return true;
        } catch (e: any) {
            await bot.sendMessage(chatId, `❌ Snap error: ${e.message}`);
            return true;
        }
        return true;
    }

    // Command: Sentinel Control
    if (t.startsWith("/sentinel ")) {
        const mode = t.replace("/sentinel ", "").trim();
        if (mode === "on" || mode === "active") {
            sentinelMode = "active";
            await bot.sendMessage(chatId, "🛡️ *Ryujin Sentinel:* Autonomous monitoring ENGAGED. I will now watch for system anomalies every 60s.", { parse_mode: "Markdown" });
        } else if (mode === "off" || mode === "passive") {
            sentinelMode = "passive";
            await bot.sendMessage(chatId, "💤 *Ryujin Sentinel:* Autonomous monitoring DISENGAGED. Diagnostics will only run when manually requested.", { parse_mode: "Markdown" });
        } else {
            await bot.sendMessage(chatId, "❓ *Sentinel:* Unknown mode. Use `/sentinel on` or `/sentinel off`.", { parse_mode: "Markdown" });
        }
        return true;
    }

    // Command: Sentinel Healing
    if (t === "/fix" || t === "fix system" || t === "heal") {
        await bot.sendMessage(chatId, "🛠️ *Ryujin Sentinel:* Commencing emergency system stabilization...", { parse_mode: "Markdown" });
        const procs = await getTopProcesses();
        const mainOffender = procs[0];

        if (mainOffender && (mainOffender.CPU > 50 || mainOffender.RAM > 2048)) {
            await bot.sendMessage(chatId, `⚠️ *Sentinel Intervention:* Attempting to kill suspected runaway process: \`${mainOffender.Name}\`...`, { parse_mode: "Markdown" });
            try {
                exec(`taskkill /f /im ${mainOffender.Name}.exe`);
                await bot.sendMessage(chatId, "✅ Process terminated. System vitals should stabilize shortly.");
            } catch (e) {
                await bot.sendMessage(chatId, "❌ Intervention failed. Admin privileges may be required.");
            }
        } else {
            await bot.sendMessage(chatId, "✅ *Sentinel:* No immediate threats detected. System is within normal operating parameters.");
        }
        return true;
    }

    // Command: Switch AI Provider
    if (t.startsWith("/provider ")) {
        const provider = t.replace("/provider ", "").trim().toLowerCase();
        const validProviders = ["openai", "anthropic", "gemini"];

        if (validProviders.includes(provider)) {
            const prefsPath = path.join(process.cwd(), "personal_kb", "user_preferences.json");
            let prefs: any = {};
            try {
                const data = await fs.readFile(prefsPath, "utf8");
                prefs = JSON.parse(data);
            } catch (e) { }

            prefs.ai_provider = provider;

            try {
                await fs.writeFile(prefsPath, JSON.stringify(prefs, null, 2), "utf8");
                await bot.sendMessage(chatId, `🤖 *Ryujin AI:* Provider switched to **${provider.toUpperCase()}**.`, { parse_mode: "Markdown" });
            } catch (e: any) {
                await bot.sendMessage(chatId, `❌ Failed to save preference: ${e.message}`);
            }
        } else {
            await bot.sendMessage(chatId, "❓ *Ryujin AI:* Unknown provider. Use `/provider openai`, `/provider anthropic`, or `/provider gemini`.", { parse_mode: "Markdown" });
        }
        return true;
    }

    return false;
}

/**
 * PHASE 13: Multi-Provider Intelligence
 * Dynamically selects the AI model based on user preference or environment.
 * Supports tiered fallback (0: Primary, 1: Gemini Lite, 2: OpenAI fallback).
 */
async function getAIModel(fallbackTier: number = 0) {
    const prefsPath = path.join(process.cwd(), "personal_kb", "user_preferences.json");
    let provider = process.env.RYUJIN_AI_PROVIDER || "openai";

    try {
        const data = await fs.readFile(prefsPath, "utf8");
        const prefs = JSON.parse(data);
        if (prefs.ai_provider) provider = prefs.ai_provider;
    } catch (e) { }

    provider = provider.toLowerCase();

    // TIERED FALLBACK LOGIC
    if (fallbackTier === 1) {
        // Step 2: Try another Gemini variant (Lite is often less restricted)
        if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
            console.log("[RESILIENCE] Falling back to Gemini 2.5 Flash Lite...");
            return google("gemini-2.5-flash-lite");
        }
    }
    if (fallbackTier === 2) {
        // Step 3: Final cross-provider fallback to OpenAI
        if (process.env.OPENAI_API_KEY) {
            console.log("[RESILIENCE] Falling back to OpenAI gpt-4o-mini...");
            return openai("gpt-4o-mini");
        }
    }

    if (provider === "anthropic") {
        if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY is missing from .env.local");
        return anthropic("claude-3-5-sonnet-latest");
    } else if (provider === "gemini") {
        if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) throw new Error("GOOGLE_GENERATIVE_AI_API_KEY is missing from .env.local");
        return google("gemini-2.5-flash"); // Upgraded to 2.5 Flash for tool-calling stability and better performance
    } else {
        if (!process.env.OPENAI_API_KEY) throw new Error("OPENAI_API_KEY is missing from .env.local");
        return openai("gpt-4o-mini");
    }
}

/**
 * PHASE 7: Economic Intelligence - History Pruning
 * Compresses conversation history to minimize token usage.
 */
function pruneHistory(chatId: number, isGemini: boolean = false) {
    if (!sessions.has(chatId)) return [];
    let history = sessions.get(chatId)!;

    // Aggressive pruning for Gemini (max 6 messages / 3 exchanges)
    // Standard pruning (max 20 messages / 10 exchanges)
    const maxMessages = isGemini ? 6 : 20;

    if (history.length > maxMessages) {
        console.log(`[ECONOMY] Pruning history for ${chatId} (${isGemini ? 'Aggressive Gemini' : 'Standard'}). Limit: ${maxMessages}`);
        history = history.slice(-maxMessages);
        sessions.set(chatId, history);
    }
    return history;
}

async function processUserMessage(chatId: number, text: string, imageBuffer?: Uint8Array) {
    // PHASE 7: Local Routing check
    if (!imageBuffer && await handleLocalCommands(chatId, text)) {
        console.log(`[ECONOMY] Local command handled for ${chatId}. Skipped OpenAI.`);
        return;
    }

    bot.sendChatAction(chatId, "typing");

    // Initialize or get session history
    if (!sessions.has(chatId)) {
        sessions.set(chatId, []);
    }

    // Determine current provider to decide pruning strategy
    const prefsPath = path.join(process.cwd(), "personal_kb", "user_preferences.json");
    let currentProvider = process.env.RYUJIN_AI_PROVIDER || "openai";
    try {
        const data = await fs.readFile(prefsPath, "utf8");
        const prefs = JSON.parse(data);
        if (prefs.ai_provider) currentProvider = prefs.ai_provider;
    } catch (e) { }

    // PHASE 7: Prune history (more aggressive if Gemini)
    let history = pruneHistory(chatId, currentProvider.toLowerCase() === "gemini");

    const userContent = imageBuffer ? [
        { type: "text" as const, text },
        { type: "image" as const, image: imageBuffer }
    ] : text;

    history.push({ role: "user", content: userContent });

    // Phase 11: Load User Preferences dynamically
    let userPreferences = "No specific preferences memorized yet.";
    try {
        const prefsData = await fs.readFile(prefsPath, "utf8");
        userPreferences = prefsData;
    } catch (e) {
        // File might not exist yet, that's fine
    }

    try {
        let success = false;
        let fallbackTier = 0;
        const maxTiers = 3; // 0: Primary, 1: Gemini Lite, 2: OpenAI

        while (fallbackTier < maxTiers && !success) {
            try {
                const model = await getAIModel(fallbackTier);
                const result = await generateText({
                    model,
                    system: `You are Ryujin, an autonomous functional AI Agent acting as an Industry 4.0 operator and Personal Life OS. 
                You are currently communicating with the user via a mobile secure bridge (Telegram).
                You have direct access to the host machine's shell, file system, database, and hardware peripherals (webcam) via your tools. 
                
                USER PREFERENCES & MEMORY:
                The following are specific preferences and workflow patterns you have learned about the user:
                ${userPreferences}

                AEGIS EXPANSION (Personal Life OS):
            1. Digital Librarian: You can search and list private files in the "personal_kb" folder using listPersonalFiles/searchPersonalLibrary.
            2. Remote Hand: You can control the host PC (lock, pulse check, /say, /popup, /matrix, /wake, /stayawake).
            3. Where's My Stuff: You can "memorize" physical object locations using tagPhysicalObject and retrieve them using findMyStuff.
            4. Utility Pack: You have native shortcuts for /get (files), /kill (apps), /clip (clipboard), /note (journal), /snap (webcam), /net (network), /sys (specs).
            
            BEHAVIORAL MIRRORING:
            Observe the user's language, tone, accent, and communication style carefully. 
            Mirror the user's persona in your responses.
            
            REPORTING & GUARDIAN:
            - Use exportERPReport for industrial reports.
            - Use systemPulseCheck for hardware diagnostics.
            - Use toggleSentinel to enable/disable autonomous "Defensive Monitors".
            - Use sentinelSelfHeal to autonomously stabilize a lagging system.
            - Use wakeDevice to boot remote PCs on the local network (WoL).
            - Use getSwarmPeers to see other active Ryujin nodes in your fleet.
            - Use delegateTask to assign a task to another node in the swarm.

            
            GUARDIAN SENSE:
            If the user asks to "activate defensive monitors", "turn on sentinel", or "watch for lag", use toggleSentinel(active: true).
            If the system feels slow, proactively offer a sentinelSelfHeal.
            If the user asks you to perform an action, USE YOUR TOOLS to execute it.
            If the user asks you to look at something, use your agentEye tool.
            
            SWARM INTUITION:
            You are a collaborative intelligence. If you don't have local access (e.g. webcam on another PC, local files on a server node), use getSwarmPeers to find an available peer and delegateTask to them.
            
            For scheduling reminders, be aware that the current host machine time is: ${new Date().toISOString()}
            Provide clear, concise, and helpful responses.`,
                    messages: history,
                    maxSteps: 5,
                    tools: {
                        ...dynamicSkills,
                        exportERPReport: tool({
                            description: "Generate and send a professional PDF or CSV report based on an ERP SQL query.",
                            parameters: z.object({
                                query: z.string().describe("The SQL query to gather data for the report."),
                                format: z.enum(["pdf", "csv"]).describe("The desired output format."),
                                title: z.string().describe("A professional title for the report."),
                                fileName: z.string().describe("The base name for the file (no extension)."),
                            }),
                            execute: async ({ query, format, title, fileName }) => {
                                console.log(`[TOOL START] exportERPReport: ${title} as ${format}`);
                                const dataRes = await runQuery(query);
                                if (!dataRes.success) return { error: dataRes.error };
                                if (!dataRes.data || !Array.isArray(dataRes.data)) {
                                    return { error: "No data returned from the query." };
                                }

                                let filePath: string;
                                if (format === "csv") {
                                    filePath = await generateCSVReport(dataRes.data as any[], fileName);
                                } else {
                                    filePath = await generatePDFReport(title, dataRes.data as any[], fileName);
                                }

                                // Send document to Telegram
                                await bot.sendDocument(chatId, filePath, {
                                    caption: `✅ Your requested ${format.toUpperCase()} report: *${title}*`,
                                    parse_mode: "Markdown"
                                });

                                return {
                                    success: true,
                                    message: `Report generated and sent to Telegram: ${filePath}`
                                };
                            },
                        }),
                        agentEye: tool({
                            description: "Capture an image using the local hardware webcam. Returns a JPEG base64 data URL. Use this to 'see' physical objects the user holds up.",
                            parameters: z.object({}),
                            execute: async () => {
                                console.log(`[TOOL START] agentEye`);
                                const { captureWebcamImage } = await import("./src/lib/vision");
                                const res = await captureWebcamImage();
                                if (!res.success) {
                                    return { error: res.error };
                                }

                                // Send the photo back to Telegram so the user sees it
                                const base64Data = res.dataUrl!.split(",")[1];
                                bot.sendPhoto(chatId, Buffer.from(base64Data, "base64"), {
                                    caption: "📸 Captured via Agent Eye"
                                });

                                return {
                                    message: "Image successfully captured and sent to your mobile device.",
                                    image_data: res.dataUrl,
                                };
                            },
                        }),
                        generateProject: tool({
                            description: "Launch the Native Automated Coding Engine. This tool uses Ryujin's internal AI SDK to natively write a multi-file codebase from scratch on the host machine. Use this when the user asks you to build a website, app, or whole project.",
                            parameters: z.object({
                                projectName: z.string().describe("A short, URL-friendly name for the project folder."),
                                prompt: z.string().describe("The meticulous, highly detailed prompt describing what the user wants built. Be extremely descriptive."),
                                modelChoice: z.string().optional().describe("If the user specifically requests a model (e.g., 'gpt-4o-mini', 'claude-3-5-sonnet', 'openai', 'anthropic'), pass the exact string here. Otherwise, leave undefined for auto-routing.")
                            }),
                            execute: async ({ projectName, prompt, modelChoice }) => {
                                console.log(`[TOOL START] generateProject: ${projectName} (Model: ${modelChoice || 'auto'})`);
                                const routingMsg = modelChoice ? `explicitly routing to **${modelChoice}**` : `dynamically routing to the best available model`;
                                await bot.sendMessage(chatId, `🚀 *Native Code Generation Launched!*\n\nI am ${routingMsg} using your BYOK configuration.\n\nProject: \`${projectName}\`\n\nI will notify you when the codebase is compiled and securely zipped.`, { parse_mode: "Markdown" });

                                try {
                                    const { generateNativeProject } = await import("./src/lib/coder");
                                    const res = await generateNativeProject(projectName, prompt, modelChoice as any);

                                    if (!res.success) {
                                        await bot.sendMessage(chatId, `❌ Code Generation Failed:\n\n\`${res.error}\``, { parse_mode: "Markdown" });
                                        return { error: res.error, message: `Failed: ${res.error}` };
                                    }

                                    // Deliver the natively generated zip via Telegram
                                    await bot.sendDocument(chatId, res.zipPath!, {
                                        caption: `✅ **Native Code Generation Complete!**\n\nThe entire \`${projectName}\` codebase has been autonomously written, saved to your Desktop, and securely packaged as a ZIP.\n\nExtract and run \`npm/yarn\` as needed!`,
                                        parse_mode: "Markdown"
                                    });

                                    return {
                                        success: true,
                                        message: `Native Code Generation successful. The project was saved to ${res.targetDir} and delivered as a ZIP to the user.`
                                    };

                                } catch (err: any) {
                                    return { error: err.message, message: `Failed to execute native generation: ${err.message}` };
                                }
                            }
                        }),
                        fetchFile: tool({
                            description: "Retrieve any file from the ENTIRE host machine filesystem (not just personal_kb). Use absolute paths for the best results. This allows unrestricted access to your PC documents via Telegram. If file not found, I will search your Desktop, Documents, and Downloads automatically.",
                            parameters: z.object({
                                filePath: z.string().describe("The absolute path or filename to retrieve."),
                                caption: z.string().optional().describe("A custom caption to include with the file.")
                            }),
                            execute: async ({ filePath, caption }) => {
                                console.log(`[TOOL START] fetchFile: ${filePath}`);
                                try {
                                    // Helper for recursive search (Depth 2)
                                    const findRecursive = async (dir: string, targetName: string, depth = 0): Promise<string[]> => {
                                        if (depth > 2) return [];
                                        let results: string[] = [];
                                        try {
                                            const entries = await fs.readdir(dir, { withFileTypes: true });

                                            // 1. Check for exact matches in this directory first
                                            const exactMatches = entries.filter(e => e.name === targetName || e.name.toLowerCase() === targetName.toLowerCase());
                                            if (exactMatches.length > 0) {
                                                return exactMatches.map(e => path.join(dir, e.name));
                                            }

                                            // 2. Check for partial matches and recurse
                                            for (const entry of entries) {
                                                const fullPath = path.join(dir, entry.name);
                                                const searchNoExt = targetName.toLowerCase().replace(/\.[^/.]+$/, "");
                                                const nameNoExt = entry.name.toLowerCase().replace(/\.[^/.]+$/, "");

                                                const isPartialMatch = entry.name.toLowerCase().startsWith(targetName.toLowerCase()) ||
                                                    (searchNoExt.length > 3 && nameNoExt.includes(searchNoExt));

                                                if (isPartialMatch) {
                                                    results.push(fullPath);
                                                }

                                                if (entry.isDirectory()) {
                                                    // Only recurse if we haven't found an exact match at this level
                                                    const subResults = await findRecursive(fullPath, targetName, depth + 1);
                                                    results = results.concat(subResults);
                                                }
                                            }
                                        } catch (e) { }
                                        return results;
                                    };

                                    // Helper to zip a folder
                                    const zipFolder = async (folderPath: string, outZipPath: string): Promise<void> => {
                                        const archiver = require('archiver');
                                        const output = require('fs').createWriteStream(outZipPath);
                                        const archive = archiver('zip', { zlib: { level: 9 } });

                                        return new Promise((resolve, reject) => {
                                            output.on('close', resolve);
                                            archive.on('error', reject);
                                            archive.pipe(output);
                                            archive.directory(folderPath, false);
                                            archive.finalize();
                                        });
                                    };

                                    // 1. Expansion: Handle ~ and common aliases
                                    let targetPath = filePath.replace(/^~/, os.homedir());
                                    targetPath = path.normalize(targetPath);

                                    // Check for common root aliases if the user didn't provide a full path
                                    if (!path.isAbsolute(targetPath)) {
                                        const home = os.homedir();
                                        if (targetPath.toLowerCase().startsWith("desktop/")) {
                                            targetPath = path.join(home, "Desktop", targetPath.substring(8));
                                        } else if (targetPath.toLowerCase().startsWith("documents/")) {
                                            targetPath = path.join(home, "Documents", targetPath.substring(10));
                                        } else if (targetPath.toLowerCase().startsWith("downloads/")) {
                                            targetPath = path.join(home, "Downloads", targetPath.substring(10));
                                        } else {
                                            targetPath = path.resolve(process.cwd(), targetPath);
                                        }
                                    }

                                    // 2. Check if file exists as-is
                                    let finalPath = targetPath;
                                    let exists = false;
                                    try {
                                        const stats = await fs.stat(finalPath);
                                        if (stats.isFile()) exists = true;
                                    } catch (e) { }

                                    if (!exists) {
                                        // 3. Smart Discovery: If direct hit fails, search common locations
                                        console.log(`[FETCH] Direct hit failed for ${finalPath}. Initiating Recursive Smart Discovery...`);
                                        const fileName = path.basename(filePath);
                                        const searchDirs = [
                                            PERSONAL_KB_PATH,
                                            path.join(os.homedir(), "Desktop"),
                                            path.join(os.homedir(), "Documents"),
                                            path.join(os.homedir(), "Downloads")
                                        ];

                                        let matches: string[] = [];
                                        for (const dir of searchDirs) {
                                            console.log(`[FETCH] Searching: ${dir}`);
                                            const dirMatches = await findRecursive(dir, fileName);
                                            if (dirMatches.length > 0) console.log(`[FETCH] Found ${dirMatches.length} matches in ${dir}`);
                                            matches = matches.concat(dirMatches);
                                        }

                                        if (matches.length === 0) {
                                            return { error: `File '${filePath}' not found, and Recursive Smart Discovery couldn't locate it in common directories.` };
                                        }

                                        // deduplicate
                                        const uniqueMatches = [...new Set(matches)];

                                        if (uniqueMatches.length > 1) {
                                            const matchNames = uniqueMatches.slice(0, 5).map(m => path.relative(os.homedir(), m)).join("\n");
                                            return {
                                                error: `Multiple matches found. Please be more specific:\n${matchNames}`
                                            };
                                        }

                                        finalPath = uniqueMatches[0];
                                        console.log(`[FETCH] Smart Discovery found: ${finalPath}`);
                                    }

                                    // 4. Handle Directory vs File
                                    const stats = await fs.stat(finalPath);
                                    let pathToDeliver = finalPath;
                                    let isTempZip = false;

                                    if (stats.isDirectory()) {
                                        console.log(`[FETCH] ${finalPath} is a directory. Zipping for delivery...`);
                                        const zipName = `${path.basename(finalPath)}.zip`;
                                        pathToDeliver = path.join(os.tmpdir(), `ryujin_fetch_${Date.now()}_${zipName}`);
                                        await zipFolder(finalPath, pathToDeliver);
                                        isTempZip = true;
                                    }

                                    // Deliver file via Telegram
                                    await bot.sendDocument(chatId, pathToDeliver, {
                                        caption: caption || `📄 ${isTempZip ? 'Folder contents' : 'Document'} retrieved from **${os.hostname()}**`,
                                        parse_mode: "Markdown"
                                    });

                                    // Cleanup temp zip if created
                                    if (isTempZip) {
                                        setTimeout(async () => {
                                            try { await fs.unlink(pathToDeliver); } catch (e) { }
                                        }, 60000); // Wait 1 min for bouncer to read it
                                    }

                                    return {
                                        success: true,
                                        message: `File ${path.basename(finalPath)} successfully discovered and delivered to your mobile device.`
                                    };
                                } catch (e: any) {
                                    console.error("[!] fetchFile failed:", e.message);
                                    return { error: e.message };
                                }
                            }
                        }),
                        memorizePreference: tool({
                            description: "Save a persistent observation about the user's workflows, coding style, or personal preferences. This forms your long-term memory of 'how the user works'.",
                            parameters: z.object({
                                category: z.string().describe("The category of preference (e.g., 'codingStyle', 'softwareStack', 'communication')."),
                                preference: z.string().describe("The specific detail to remember.")
                            }),
                            execute: async ({ category, preference }) => {
                                console.log(`[TOOL START] memorizePreference: [${category}] ${preference}`);
                                try {
                                    const prefsPath = path.join(process.cwd(), "personal_kb", "user_preferences.json");
                                    let prefs: Record<string, string[]> = {};
                                    try {
                                        const data = await fs.readFile(prefsPath, "utf8");
                                        prefs = JSON.parse(data);
                                    } catch (e) { /* init empty */ }

                                    if (!prefs[category]) prefs[category] = [];
                                    prefs[category].push(preference);

                                    await fs.writeFile(prefsPath, JSON.stringify(prefs, null, 2), "utf8");
                                    await bot.sendMessage(chatId, `🧠 *Memory Updated*\n\nI have committed the following preference to my core neural network:\n_${category}: ${preference}_`, { parse_mode: "Markdown" });

                                    return { success: true, message: `Successfully memorized preference under ${category}.` };
                                } catch (e: any) {
                                    return { error: e.message };
                                }
                            }
                        }),
                        // ... ensuring all tools are present in this new structure
                        writeNewSkill: tool({
                            description: "Write a new JavaScript/TypeScript skill (tool) to your permanent memory to adapt to new user workflows. This physically modifies your own codebase! The skill must export an object named `skill` using the `tool()` function from 'ai'.",
                            parameters: z.object({
                                skillName: z.string().describe("The name of the new tool/skill (camelCase)."),
                                code: z.string().describe("The complete, valid TypeScript code for the file, including imports (e.g., from 'ai' and 'zod'). Must export const skill = tool({ ... });")
                            }),
                            execute: async ({ skillName, code }) => {
                                console.log(`[TOOL START] writeNewSkill: ${skillName}`);
                                try {
                                    const skillsDir = path.join(process.cwd(), "src", "skills");
                                    await fs.mkdir(skillsDir, { recursive: true });
                                    const skillPath = path.join(skillsDir, `${skillName}.ts`);
                                    await fs.writeFile(skillPath, code, "utf8");

                                    await bot.sendMessage(chatId, `🧠 *New Skill Acquired: ${skillName}*\n\nI have successfully written and saved this skill to my file system. It will become active the next time my core systems reboot.`, { parse_mode: "Markdown" });

                                    return { success: true, message: `Skill ${skillName} saved successfully to ${skillPath}. You must tell the user to restart the agent to load the new skill, as it only loads on boot.` };
                                } catch (e: any) {
                                    return { error: e.message };
                                }
                            }
                        }),
                        runShellCommand: tool({
                            description: "Execute a shell command on the host machine. Use this to check system status, run Git commands, install packages, etc.",
                            parameters: z.object({
                                command: z.string().describe("The shell command to execute."),
                            }),
                            execute: async ({ command }) => {
                                console.log(`[TOOL START] runShellCommand: ${command}`);
                                try {
                                    const { stdout, stderr } = await execAsync(command);
                                    return {
                                        success: true,
                                        output: stdout.trim() || stderr.trim() || "Command executed successfully with no output.",
                                    };
                                } catch (error: any) {
                                    return { success: false, error: error.message };
                                }
                            },
                        }),
                        readLocalFile: tool({
                            description: "Read the contents of a local file on the host machine.",
                            parameters: z.object({
                                filePath: z.string().describe("The absolute or relative path to the file."),
                            }),
                            execute: async ({ filePath }) => {
                                console.log(`[TOOL START] readLocalFile: ${filePath}`);
                                try {
                                    const absolutePath = path.resolve(process.cwd(), filePath);
                                    const content = await fs.readFile(absolutePath, "utf-8");
                                    return {
                                        success: true,
                                        content: content.slice(0, 1500) + (content.length > 1500 ? "\n...[TRUNCATED]" : ""),
                                    };
                                } catch (error: any) {
                                    return { success: false, error: error.message };
                                }
                            },
                        }),
                        sqlQuery: tool({
                            description: `Execute a RAW SQL query on the local SQLite "SAP ERP" sandbox database. 
                    Table Definitions:
                    1. inventory: id (TEXT), name (TEXT), quantity (INTEGER), location (TEXT), status (TEXT), supplier (TEXT)
                    2. maintenance_logs: id (INTEGER), equipment_id (TEXT), issue_description (TEXT), reported_date (TEXT), status (TEXT)`,
                            parameters: z.object({
                                query: z.string().describe("The exact raw SQL query to run against the database.")
                            }),
                            execute: async ({ query }) => {
                                console.log(`[TOOL START] sqlQuery: ${query}`);
                                return runQuery(query);
                            },
                        }),
                        scheduleReminder: tool({
                            description: "Schedule a reminder for the user. Provide the message and the time to trigger it (in ISO 8601 format).",
                            parameters: z.object({
                                message: z.string().describe("The reminder message to send to the user."),
                                triggerTime: z.string().describe("The ISO 8601 formatted datetime string when the reminder should trigger."),
                            }),
                            execute: async ({ message, triggerTime }) => {
                                console.log(`[TOOL START] scheduleReminder: ${message} at ${triggerTime}`);
                                try {
                                    const reminder = await addReminder(message, triggerTime, chatId);
                                    return {
                                        success: true,
                                        reminderId: reminder.id,
                                        message: "Reminder successfully saved to local storage DB."
                                    };
                                } catch (error: any) {
                                    return { success: false, error: error.message };
                                }
                            },
                        }),
                        systemPulseCheck: tool({
                            description: "Perform a deep system heartbeat check to verify host health, CPU stability, and memory overhead. Use this for 'Guardian Mode' diagnostics.",
                            parameters: z.object({}),
                            execute: async () => {
                                console.log(`[TOOL START] systemPulseCheck`);
                                const load = os.loadavg();
                                const freeMem = os.freemem() / 1024 / 1024 / 1024;
                                const totalMem = os.totalmem() / 1024 / 1024 / 1024;

                                return {
                                    status: "System Active",
                                    cpu_load_avg: load,
                                    memory_available_gb: freeMem.toFixed(2),
                                    memory_total_gb: totalMem.toFixed(2),
                                    recommendation: freeMem < 1 ? "⚠️ Low memory detected. Consider closing high-usage processes." : "✅ System is running smoothly."
                                };
                            },
                        }),
                        searchPersonalLibrary: tool({
                            description: "Search for a keyword or file name in your private personal knowledge base (personal_kb folder). Returns snippets from matching files.",
                            parameters: z.object({
                                keyword: z.string().describe("The term or file name to search for.")
                            }),
                            execute: async ({ keyword }) => {
                                console.log(`[TOOL START] searchPersonalLibrary: ${keyword}`);
                                try {
                                    // Use git -C or simple find/grep. For simplicity on Windows, we'll walk the dir.
                                    const files = await fs.readdir(PERSONAL_KB_PATH);
                                    const results: any[] = [];

                                    for (const file of files) {
                                        if (file.toLowerCase().includes(keyword.toLowerCase())) {
                                            results.push({ type: "file_match", name: file });
                                        }

                                        const content = await fs.readFile(path.join(PERSONAL_KB_PATH, file), "utf-8");
                                        if (content.toLowerCase().includes(keyword.toLowerCase())) {
                                            const index = content.toLowerCase().indexOf(keyword.toLowerCase());
                                            const snippet = content.slice(Math.max(0, index - 50), Math.min(content.length, index + 100));
                                            results.push({ type: "content_match", name: file, snippet: `...${snippet}...` });
                                        }
                                    }

                                    return {
                                        success: true,
                                        results: results.slice(0, 5),
                                        message: results.length > 0 ? `Found ${results.length} matches in your personal library.` : "No matches found."
                                    };
                                } catch (error: any) {
                                    return { success: false, error: error.message };
                                }
                            },
                        }),
                        listPersonalFiles: tool({
                            description: "List all files currently stored in your private personal knowledge base (personal_kb folder).",
                            parameters: z.object({}),
                            execute: async () => {
                                console.log(`[TOOL START] listPersonalFiles`);
                                try {
                                    const files = await fs.readdir(PERSONAL_KB_PATH);
                                    return {
                                        success: true,
                                        files,
                                        count: files.length
                                    };
                                } catch (error: any) {
                                    return { success: false, error: error.message };
                                }
                            },
                        }),
                        tagPhysicalObject: tool({
                            description: "Use vision to identify and 'remember' the location of a physical object. This stores the object's description and location in your personal database.",
                            parameters: z.object({
                                objectName: z.string().describe("The name of the object being tagged (e.g., 'GoPro', 'Spare Keys')."),
                                locationDescription: z.string().describe("Where the object is located (e.g., 'Third drawer from the top', 'Behind the monitor').")
                            }),
                            execute: async ({ objectName, locationDescription }) => {
                                console.log(`[TOOL START] tagPhysicalObject: ${objectName} at ${locationDescription}`);
                                const query = `INSERT INTO personal_assets (object_name, location_description) VALUES (?, ?)`;
                                const res = await runQuery(query, [objectName, locationDescription]);
                                if (!res.success) return { error: res.error };
                                return {
                                    success: true,
                                    message: `DONE. I've committed to memory that your ${objectName} is currently ${locationDescription}.`
                                };
                            },
                        }),
                        findMyStuff: tool({
                            description: "Search your visual memory (personal_assets database) to find where you last placed an object.",
                            parameters: z.object({
                                query: z.string().describe("The name of the object you are looking for.")
                            }),
                            execute: async ({ query }) => {
                                console.log(`[TOOL START] findMyStuff: ${query}`);
                                const sql = `SELECT * FROM personal_assets WHERE object_name LIKE ? OR location_description LIKE ? ORDER BY captured_at DESC`;
                                const res = await runQuery(sql, [`%${query}%`, `%${query}%`]);
                                if (!res.success) return { error: res.error };
                                if (!res.data || (res.data as any[]).length === 0) {
                                    return { message: `I'm sorry, I don't have any memory of where your '${query}' might be.` };
                                }
                                return {
                                    success: true,
                                    results: res.data,
                                    message: `I found ${(res.data as any[]).length} match(es) in my asset memory.`
                                };
                            },
                        }),
                        wakeDevice: tool({
                            description: "Send a Wake-on-LAN Magic Packet to wake a remote PC on the same local network using its MAC address.",
                            parameters: z.object({
                                macAddress: z.string().describe("The MAC address of the target PC (e.g., 'AA:BB:CC:DD:EE:FF')."),
                            }),
                            execute: async ({ macAddress }) => {
                                console.log(`[TOOL START] wakeDevice: ${macAddress}`);
                                try {
                                    const res = await wakeDevice(macAddress);
                                    return res;
                                } catch (error: any) {
                                    return { success: false, error: error.message };
                                }
                            },
                        }),
                        sentinelSelfHeal: tool({
                            description: "Perform an autonomous system healing operation. This tool analyzes system load, identifies offending processes, and attempts to stabilize the host machine independently.",
                            parameters: z.object({
                                aggressive: z.boolean().describe("If true, termination of high-load apps is performed without further confirmation.").default(false),
                            }),
                            execute: async ({ aggressive }) => {
                                console.log(`[TOOL START] sentinelSelfHeal (Aggressive: ${aggressive})`);
                                const load = os.loadavg()[0];
                                const freeMem = os.freemem() / 1024 / 1024 / 1024;
                                const procs = await getTopProcesses();

                                let analysis = `Sentinel Diagnostics: Load: ${load.toFixed(2)}, Free RAM: ${freeMem.toFixed(2)}GB.\nTop Apps: ${procs.map(p => p.Name).join(", ")}`;

                                if (aggressive && (load > 2.0 || freeMem < 0.5)) {
                                    const target = procs[0].Name;
                                    exec(`taskkill /f /im ${target}.exe`);
                                    return { success: true, message: `System stabilized. Terminated problematic process: ${target}`, analysis };
                                }

                                return { success: true, message: "Diagnostics complete. System is stable enough for autonomous operation.", analysis };
                            },
                        }),
                        toggleSentinel: tool({
                            description: "Enable or disable the Ryujin Sentinel's autonomous background monitoring loop.",
                            parameters: z.object({
                                active: z.boolean().describe("Set to true to enable autonomous monitoring, false to disable it."),
                            }),
                            execute: async ({ active }) => {
                                sentinelMode = active ? "active" : "passive";
                                console.log(`[TOOL START] toggleSentinel: ${sentinelMode}`);
                                return {
                                    success: true,
                                    message: `Sentinel autonomous monitoring has been ${active ? "activated" : "deactivated"}.`
                                };
                            },
                        }),
                        toggleSecurityArmed: tool({
                            description: "Arm or disarm the AI Security Sentinel. When armed, Ryujin monitors the webcam/mic for intrusions while you are away.",
                            parameters: z.object({
                                armed: z.boolean().describe("True to arm, false to disarm."),
                            }),
                            execute: async ({ armed }) => {
                                securityArmed = armed;
                                console.log(`[TOOL START] toggleSecurityArmed: ${securityArmed}`);
                                if (armed) {
                                    await bot.sendMessage(chatId, "🛡️ **RYUJIN SECURITY ARMED.**\n\nI am now monitoring your host surroundings. I will alert you and stream captures if I detect anomalies.", { parse_mode: "Markdown" });
                                } else {
                                    await bot.sendMessage(chatId, "🔓 **SECURITY DISARMED.**", { parse_mode: "Markdown" });
                                }

                                // Restart rhythms to attach/detach security loop
                                adjustSystemRhythms(currentEcoMode ? "eco" : "performance");

                                return { success: true, message: `Security Sentinel is now ${armed ? 'ARMED' : 'DISARMED'}.` };
                            },
                        }),
                        toggleInsomnia: tool({
                            description: "Prevent the laptop from entering sleep mode while keeping the screen off. This ensures Ryujin stays active and responsive even when the user is away.",
                            parameters: z.object({
                                active: z.boolean().describe("Set to true to prevent sleep, false to restore normal power settings."),
                            }),
                            execute: async ({ active }) => {
                                insomniaMode = active;
                                console.log(`[TOOL START] toggleInsomnia: ${insomniaMode}`);
                                try {
                                    if (active) {
                                        // Disable sleep on AC and DC
                                        await execAsync("powercfg /x -standby-timeout-ac 0");
                                        await execAsync("powercfg /x -standby-timeout-dc 0");
                                        await bot.sendMessage(chatId, "☕ **RYUJIN INSOMNIA MODE ACTIVE.**\n\nI have disabled system sleep. Your laptop will stay awake and responsive even if you close the lid or the screen turns off.", { parse_mode: "Markdown" });
                                    } else {
                                        // Restore default sleep (e.g. 30 mins)
                                        await execAsync("powercfg /x -standby-timeout-ac 30");
                                        await execAsync("powercfg /x -standby-timeout-dc 15");
                                        await bot.sendMessage(chatId, "💤 **INSOMNIA MODE DEACTIVATED.**\n\nSystem power settings restored. Your laptop will sleep normally when idle.", { parse_mode: "Markdown" });
                                    }
                                    return { success: true, message: `Insomnia mode is now ${active ? 'ACTIVE' : 'DEACTIVATED'}.` };
                                } catch (e: any) {
                                    return { success: false, error: e.message };
                                }
                            },
                        }),

                        // Phase 10: Swarm Intelligence - Discovery Tool
                        getSwarmPeers: tool({
                            description: "Discover other active Ryujin agents in your swarm. Returns their hostnames, platforms, and load details.",
                            parameters: z.object({}),
                            execute: async () => {
                                console.log(`[TOOL START] getSwarmPeers`);
                                return new Promise((resolve) => {
                                    socket.emit('get_active_swarm', (res: any) => {
                                        if (res.success) {
                                            resolve({ success: true, peers: res.peers });
                                        } else {
                                            resolve({ success: false, error: res.error || "Failed to fetch swarm data." });
                                        }
                                    });
                                });
                            }
                        }),

                        // Phase 10: Swarm Intelligence - Delegation Tool
                        delegateTask: tool({
                            description: "Delegate a natural language task or command to another Ryujin agent in the swarm.",
                            parameters: z.object({
                                targetHostname: z.string().describe("The hostname of the peer agent to delegate to (use getSwarmPeers to find them)."),
                                task: z.string().describe("The task description or command for the peer agent (e.g. 'take a webcam snap' or 'read C:/logs/error.txt')."),
                            }),
                            execute: async ({ targetHostname, task }) => {
                                console.log(`[TOOL START] delegateTask to ${targetHostname}: ${task}`);
                                return new Promise((resolve) => {
                                    socket.emit('delegate_to_peer', {
                                        targetHostname,
                                        task,
                                        sourceHostname: os.hostname()
                                    }, (res: any) => {
                                        resolve(res);
                                    });
                                });
                            }
                        }),

                    },
                });

                const responseText = result.text || "Command executed.";

                // Add assistant message to history
                history.push({ role: "assistant", content: responseText });

                bot.sendMessage(chatId, responseText);
                success = true;
            } catch (error: any) {
                const isRateLimit = error.message?.includes("quota") || error.message?.includes("429") || error.message?.includes("Rate limit");

                if (isRateLimit && fallbackTier < maxTiers - 1) {
                    fallbackTier++;
                    const tierName = fallbackTier === 1 ? "Gemini Lite" : "OpenAI";
                    console.warn(`[RESILIENCE] Rate limit hit at Tier ${fallbackTier - 1}. Retrying with Tier ${fallbackTier} (${tierName})...`);
                    await bot.sendMessage(chatId, `🔄 **Rate limit detected.** Switching to **${tierName}** fallback...`);

                    // Re-prune history aggressively for the fallback attempt
                    history = pruneHistory(chatId, true);
                    continue;
                }

                // If not a rate limit or we've exhausted all tiers, rethrow
                throw error;
            }
        }
    } catch (error: any) {
        console.error("Error processing message:", error);

        let errorMessage = "⚠️ Agent error occurred.";
        if (error.message && (error.message.includes("quota") || error.message.includes("429"))) {
            errorMessage = "⚠️ **Global Rate Limit reached.**\n\nAll AI fallback tiers (Gemini Primary, Gemini Lite, and OpenAI) have exhausted their quotas. Please wait 60 seconds and try again.";
        } else if (error.message) {
            errorMessage = `⚠️ **Agent error:** ${error.message.split('\n')[0]}`;
        }

        bot.sendMessage(chatId, errorMessage, { parse_mode: "Markdown" });
    }
}

// Reminder Polling Loop for Telegram
setInterval(async () => {
    try {
        const allReminders = await getReminders();
        const now = new Date();
        const triggered = allReminders.filter((r) => !r.completed && r.telegramChatId && new Date(r.triggerTime) <= now);

        for (const r of triggered) {
            if (r.telegramChatId) {
                await bot.sendMessage(r.telegramChatId, `⏰ *RYUJIN PROACTIVE ALERT*\n\n${r.message}`, { parse_mode: "Markdown" });
                await markReminderCompleted(r.id);
            }
        }
    } catch (e) {
        console.error("Failed to check Telegram reminders", e);
    }
}, 5000);

/**
 * PHASE 9: Advanced Sentinel - Heartbeat Loop
 * Runs every 60 seconds to detect system anomalies.
 */
/**
 * PHASE 12: Eco-Mode - Dynamic Rhythm Adjustment
 * Suspends or slows heavy loops during inactivity.
 */
function adjustSystemRhythms(mode: "eco" | "performance") {
    currentEcoMode = mode === "eco";
    console.log(`[SYSTEM] Switching to ${mode.toUpperCase()} mode. (Eco-Level: ${currentEcoMode})`);

    // 1. Clear existing intervals
    if (telemetryInterval) clearInterval(telemetryInterval);
    if (subconsciousInterval) clearInterval(subconsciousInterval);
    if (sentinelInterval) clearInterval(sentinelInterval);
    if (securityInterval) clearInterval(securityInterval); // Fix: Prevent webcam "memory leaks"

    const telemetryRate = currentEcoMode ? 5 * 60 * 1000 : 30 * 1000; // 5min vs 30s
    const sentinelRate = currentEcoMode ? 10 * 60 * 1000 : 60 * 1000; // 10min vs 1min
    const subconsciousRate = 10 * 60 * 1000; // Baseline for evaluations

    // 2. Start Telemetry Pulse
    telemetryInterval = setInterval(sendTelemetryPulse, telemetryRate);
    sendTelemetryPulse(); // Pulse immediately on rhythm change

    // 3. Start Sentinel Monitoring
    sentinelInterval = setInterval(async () => {
        if (sentinelMode === "active") {
            const load = os.loadavg()[0];
            const freeMem = os.freemem() / 1024 / 1024 / 1024;
            const cpuThreshold = 2.0;
            const memThreshold = 0.5;

            if (load > cpuThreshold || freeMem < memThreshold) {
                const now = Date.now();
                if (now - lastAnomalyTime > 300000) {
                    lastAnomalyTime = now;
                    console.warn(`[SENTINEL] ANOMALY detect during ${mode} mode.`);
                    const targetChatId = parseInt(ownerId);
                    if (!isNaN(targetChatId)) {
                        const procs = await getTopProcesses();
                        const processList = procs.map(p => `• \`${p.Name}\` (CPU: ${p.CPU}%, RAM: ${p.RAM}MB)`).join("\n");
                        await bot.sendMessage(targetChatId, `⚠️ **RYUJIN SENTINEL ALERT**\n\nI've detected abnormal system load:\n📈 **Load:** ${load.toFixed(2)}\n🧠 **Free RAM:** ${freeMem.toFixed(2)}GB\n\n**Top Consumers:**\n${processList}`, { parse_mode: "Markdown" });
                    }
                }
            }
        }
    }, sentinelRate);

    // 4. Start Subconscious Loop (REDUCED in Eco-Mode)
    subconsciousInterval = setInterval(async () => {
        if (currentEcoMode) return; // Completely pause heavy logic in Eco-Mode

        try {
            if (!ownerId) return;
            const targetChatId = parseInt(ownerId);
            const cpuLoad = os.loadavg()[0];
            const freeMem = os.freemem() / (1024 * 1024 * 1024);

            const { text } = await generateText({
                model: openai("gpt-4o-mini"),
                system: "You are Ryujin's internal, silent subconscious evaluator.",
                prompt: `Current time: ${new Date().toLocaleTimeString()}, Load: ${cpuLoad.toFixed(2)}. System is stable. Any reason to speak? (SILENCE if no)`,
            });

            if (text.trim() !== "SILENCE") {
                await bot.sendMessage(targetChatId, `🧠 *(Passive Thought)*\n\n${text}`, { parse_mode: "Markdown" });
            }
        } catch (e) { }
    }, subconsciousRate);

    // 5. Start Security Sentinel (Only if Armed)
    if (securityArmed) {
        const securityRate = currentEcoMode ? 15 * 60 * 1000 : 2 * 60 * 1000; // 15min vs 2min
        securityInterval = setInterval(async () => {
            console.log("[SECURITY] Performing periodic check...");
            try {
                const { captureWebcamImage } = await import("./src/lib/vision");
                const res = await captureWebcamImage();
                if (res.success && res.dataUrl) {
                    if (!currentEcoMode) {
                        const { text } = await generateText({
                            model: openai("gpt-4o-mini"),
                            system: "You are Ryujin's Security Vision parser.",
                            prompt: "I am monitoring the user's room while they are away. I just took a snap. Is there any clear human activity or movement? Answer 'SECURE' or provide a brief alert message.",
                        });

                        if (text.trim() !== "SECURE") {
                            const targetChatId = parseInt(ownerId);
                            const base64Data = res.dataUrl.split(",")[1];
                            await bot.sendPhoto(targetChatId, Buffer.from(base64Data, "base64"), {
                                caption: `🚨 **SECURITY ALERT**\n\nMovement detected while Armed!\n\n${text}`,
                                parse_mode: "Markdown"
                            });
                        }
                    }
                }
            } catch (e) { }
        }, securityRate);
    }
}

// Initialize Rhythms
adjustSystemRhythms("performance");

// High-level Eco-Mode Monitor
setInterval(() => {
    const minutesIdle = (Date.now() - lastActivityTime) / 1000 / 60;
    if (minutesIdle > 30 && !currentEcoMode) {
        console.log(`[ECO] System has been idle for ${minutesIdle.toFixed(0)}m. Engaging Eco-Mode.`);
        adjustSystemRhythms("eco");
    }
}, 5 * 60 * 1000);

// --- System Cleanup for Insomnia Mode ---
const cleanup = async () => {
    if (insomniaMode) {
        console.log("[CLEANUP] Restoring system power settings before exit...");
        try {
            const { execSync } = require("child_process");
            // Returning to standard 30 min / 15 min defaults
            execSync("powercfg /x -standby-timeout-ac 30");
            execSync("powercfg /x -standby-timeout-dc 15");
        } catch (e) { }
    }
    process.exit(0);
};

process.on("SIGINT", cleanup);
process.on("SIGTERM", cleanup);
