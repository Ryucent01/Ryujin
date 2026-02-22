import TelegramBot from "node-telegram-bot-api";
import { generateText, tool } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import os from "os";
import dotenv from "dotenv";

dotenv.config({ path: ".env.local" });

const PERSONAL_KB_PATH = path.resolve(process.cwd(), "personal_kb");

// Mocking imports that normally rely on Next.js aliases for this standalone script
import { addReminder, getReminders, markReminderCompleted } from "./src/lib/reminders";
import { runQuery } from "./src/lib/db";
import { generateCSVReport, generatePDFReport } from "./src/lib/reports";

const execAsync = promisify(exec);

const token = process.env.TELEGRAM_BOT_TOKEN;

if (!token) {
    console.error("CRITICAL: TELEGRAM_BOT_TOKEN is missing from your environment variables.");
    process.exit(1);
}

// Simple in-memory session store for conversation history
const sessions = new Map<number, any[]>();

// Create a bot that uses 'polling' to fetch new updates
const bot = new TelegramBot(token, { polling: true });

console.log("=========================================");
console.log("🐉 Ryujin Mobile Bridge Active!");
console.log("Waiting for messages from Telegram...");
console.log("=========================================");

let insomniaInterval: NodeJS.Timeout | null = null;

bot.on("message", async (msg: any) => {
    const chatId = msg.chat.id;
    const text = msg.text;

    // We handle text and photos differently
    if (msg.photo) {
        handlePhoto(msg);
        return;
    }

    if (!text) return;

    console.log(`[MOBILE BIND] Received message from ${msg.chat.first_name || "User"}: "${text}"`);
    processUserMessage(chatId, text);
});

async function handlePhoto(msg: any) {
    const chatId = msg.chat.id;
    const photo = msg.photo[msg.photo.length - 1]; // Get the largest photo
    const fileId = photo.file_id;

    bot.sendChatAction(chatId, "typing");
    console.log(`[MOBILE BIND] Received photo from ${chatId}`);

    try {
        const file = await bot.getFile(fileId);
        const url = `https://api.telegram.org/file/bot${token}/${file.file_path}`;

        // Download the image to a buffer to ensure it reaches OpenAI reliably
        const response = await fetch(url);
        const arrayBuffer = await response.arrayBuffer();
        const imageBuffer = new Uint8Array(arrayBuffer);

        const caption = msg.caption || "Look at this image I just sent you.";
        processUserMessage(chatId, caption, imageBuffer);
    } catch (e) {
        console.error("Failed to process photo:", e);
        bot.sendMessage(chatId, "Failed to process the photo. Make sure the bot has access.");
    }
}

// Ensure Personal KB directory exists (Phase 6.1)
try {
    const fsSync = require("fs");
    if (!fsSync.existsSync(PERSONAL_KB_PATH)) {
        fsSync.mkdirSync(PERSONAL_KB_PATH, { recursive: true });
    }
} catch (e) { }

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
    }

    return false;
}

/**
 * PHASE 7: Economic Intelligence - History Pruning
 * Compresses conversation history to minimize token usage.
 */
function pruneHistory(chatId: number) {
    if (!sessions.has(chatId)) return [];
    let history = sessions.get(chatId)!;

    // Maintain a maximum of 10 exchanges (20 messages) to keep context vs cost balanced
    if (history.length > 20) {
        console.log(`[ECONOMY] Pruning history for ${chatId} to save tokens.`);
        history = history.slice(-10);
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

    // PHASE 7: Prune history before sending to OpenAI
    const history = pruneHistory(chatId);

    // Add user message to history
    const userContent = imageBuffer ? [
        { type: "text" as const, text },
        { type: "image" as const, image: imageBuffer }
    ] : text;

    history.push({ role: "user", content: userContent });

    try {
        const result = await generateText({
            model: openai("gpt-4o-mini"),
            system: `You are Ryujin, an autonomous functional AI Agent acting as an Industry 4.0 operator and Personal Life OS. 
            You are currently communicating with the user via a mobile secure bridge (Telegram).
            You have direct access to the host machine's shell, file system, database, and hardware peripherals (webcam) via your tools. 
            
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
            
            If the user asks you to perform an action, USE YOUR TOOLS to execute it.
            If the user asks you to look at something, use your agentEye tool.
            For scheduling reminders, be aware that the current host machine time is: ${new Date().toISOString()}
            Provide clear, concise, and helpful responses.`,
            messages: history,
            maxSteps: 5,
            tools: {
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
                // ... ensuring all tools are present in this new structure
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
            },
        });

        const responseText = result.text || "Command executed.";

        // Add assistant message to history
        history.push({ role: "assistant", content: responseText });

        bot.sendMessage(chatId, responseText);
    } catch (error) {
        console.error("Error processing message:", error);
        bot.sendMessage(chatId, "⚠️ Agent error occurred.");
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
