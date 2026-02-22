const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const TelegramBot = require('node-telegram-bot-api');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { createClerkClient } = require('@clerk/clerk-sdk-node');
const Redis = require('ioredis');
require('dotenv').config();
const { generateText, tool } = require('ai');
const { createOpenAI } = require('@ai-sdk/openai');
const { createAnthropic } = require('@ai-sdk/anthropic');
const { createGoogleGenerativeAI } = require('@ai-sdk/google');
const { z } = require('zod');

// Configuration
const PORT = process.env.PORT || 4003;
const DATA_DIR = path.join(__dirname, 'data');
const PAIRING_KEY_FILE = path.join(DATA_DIR, 'pairing_keys.json');
const TELEGRAM_MAPPING_FILE = path.join(DATA_DIR, 'telegram_mappings.json');
const REDIS_URL = process.env.REDIS_URL;

// Ensure Data Directory exists
if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
}


// Helper to load JSON files (Fallback only)
function loadJson(file) {
    try {
        if (fs.existsSync(file)) {
            return JSON.parse(fs.readFileSync(file, 'utf8'));
        }
    } catch (e) { console.error(`Failed to load ${file}`, e); }
    return {};
}

// Global cache for faster synchronous access where needed, 
// but always backed by Redis for persistence.
let pairingKeys = loadJson(PAIRING_KEY_FILE);
let telegramMappings = loadJson(TELEGRAM_MAPPING_FILE);

/**
 * --- Phase 14: Redis-Backed Persistent Auth & Mappings ---
 * Replaces disk-based JSON files for Render Free Tier compatibility.
 */
async function syncFromRedis() {
    if (!redis) return;
    try {
        const keys = await redis.hgetall('ryujin:pairing_keys');
        if (Object.keys(keys).length > 0) pairingKeys = keys;

        const mappings = await redis.hgetall('ryujin:telegram_mappings');
        if (Object.keys(mappings).length > 0) telegramMappings = mappings;

        console.log(`[✓] Sync: ${Object.keys(pairingKeys).length} pairings, ${Object.keys(telegramMappings).length} mappings loaded from Redis.`);
    } catch (e) {
        console.error('[!] Redis Sync Failed:', e.message);
    }
}

async function savePairingKey(key, userId) {
    pairingKeys[key] = userId;
    if (redis) await redis.hset('ryujin:pairing_keys', key, userId);
    // Also save to disk as local backup (if disk exists)
    saveJson(PAIRING_KEY_FILE, pairingKeys);
}

async function saveTelegramMapping(tgId, userId) {
    telegramMappings[tgId] = userId;
    if (redis) await redis.hset('ryujin:telegram_mappings', tgId, userId);
    // Also save to disk as local backup (if disk exists)
    saveJson(TELEGRAM_MAPPING_FILE, telegramMappings);
}

/**
 * Escapes characters that break Telegram's Markdown parsing.
 * Primarily handles underscores which are common in filenames and hostnames.
 */
function escapeMarkdown(text) {
    if (!text || typeof text !== 'string') return text;
    // We only escape underscores here as they are the most common source of failure
    // in filenames and hostnames. We don't escape * or [ to preserve intentional formatting
    // sent by the agent.
    return text.replace(/_/g, '\\_');
}

const clerkClient = createClerkClient({ secretKey: process.env.CLERK_SECRET_KEY });

// Global Error Handlers to prevent server crashes
process.on('unhandledRejection', (reason, promise) => {
    console.error('[!] Unhandled Rejection at:', promise, 'reason:', reason);
});
process.on('uncaughtException', (err) => {
    console.error('[!] Uncaught Exception:', err);
});


const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: '*',
    }
});

// The single "Official" Ryujin Bot
const token = process.env.BOUNCER_BOT_TOKEN;
if (!token) {
    console.error("CRITICAL: BOUNCER_BOT_TOKEN is missing in .env");
    process.exit(1);
}

const bot = new TelegramBot(token, { polling: true });

// Prevent crashes on Telegram polling errors (e.g., duplicate instances)
bot.on('polling_error', (error) => {
    console.warn(`[!] Telegram Polling Error: ${error.code} - ${error.message}`);
    if (error.code === 'ETELEGRAM' && error.message.includes('conflict')) {
        console.warn('    [TIP] Another instance of the bot is likely running. Please close other Ryujin windows!');
    }
});

// Phase 10 + 14: Redis Persistence & Horizontal Scaling Layer
const redis = REDIS_URL ? new Redis(REDIS_URL, { maxRetriesPerRequest: 3 }) : null;
const redisPub = REDIS_URL ? new Redis(REDIS_URL, { maxRetriesPerRequest: 3 }) : null;
const redisSub = REDIS_URL ? new Redis(REDIS_URL, { maxRetriesPerRequest: 3 }) : null;
if (redis) {
    redis.on('error', (e) => console.error('[!] Redis Error:', e.message));
    redis.on('connect', async () => {
        console.log('[✓] Connected to Redis for Persistent Backlog & Scaling');
        await syncFromRedis(); // Initial hydration
    });
}

// Attach Redis Adapter for horizontal multi-instance scaling
if (redisPub && redisSub) {
    io.adapter(createAdapter(redisPub, redisSub));
    console.log('[✓] Socket.IO Redis Adapter active - Bouncer is horizontally scalable!');
}

// --- Phase 14: Redis-Backed Session Helpers (replaces in-memory Maps) ---
const socketToUser = new Map(); // Local-only socket id -> userId (for THIS instance)
const activeAgents = new Map(); // Fallback in-memory

async function setSocketUserId(socketId, userId) {
    socketToUser.set(socketId, userId);
    if (redis) await redis.hset('active_agents', socketId, userId);
}

async function getSocketUserId(socketId) {
    if (socketToUser.has(socketId)) return socketToUser.get(socketId);
    if (redis) return await redis.hget('active_agents', socketId);
    return null;
}

async function removeSocketUserId(socketId) {
    socketToUser.delete(socketId);
    if (redis) await redis.hdel('active_agents', socketId);
}

/**
 * Command Backlog Management (Redis/Memory)
 */
async function getCommandBacklog(userId) {
    if (redis) {
        const data = await redis.get(`backlog:${userId}`);
        return data ? JSON.parse(data) : [];
    }
    return commandBacklog.get(userId) || [];
}

async function saveCommandBacklog(userId, backlog) {
    if (redis) {
        await redis.set(`backlog:${userId}`, JSON.stringify(backlog));
    } else {
        commandBacklog.set(userId, backlog);
    }
}

async function clearCommandBacklog(userId) {
    if (redis) {
        await redis.del(`backlog:${userId}`);
    } else {
        commandBacklog.delete(userId);
    }
}

/**
 * Fleet Status Management (Redis/Memory)
 */
async function getFleetStatus() {
    if (redis) {
        const keys = await redis.keys('telemetry:*');
        if (keys.length === 0) return [];
        const data = await redis.mget(keys);
        return data.filter(d => d).map(d => JSON.parse(d));
    }
    return Array.from(fleetStatus.values());
}

async function updateFleetStatus(userId, socketId, telemetry) {
    if (redis) {
        // Cache telemetry for 1 hour in Redis, namespaced by user AND socket
        await redis.set(`telemetry:${userId}:${socketId}`, JSON.stringify(telemetry), 'EX', 3600);
    } else {
        fleetStatus.set(`${userId}:${socketId}`, telemetry);
    }
    console.log(`[ telemetry ] Received from ${telemetry.hostname || userId} (Socket: ${socketId})`);
}


const commandBacklog = new Map(); // Fallback
const fleetStatus = new Map();    // Fallback

// --- Socket.io (The Secure Tunnel) ---

io.on('connection', (socket) => {
    console.log(`[+] New Agent Connected: ${socket.id}`);

    // The Desktop Agent calls this to link the PC to a User Account
    socket.on('register_agent', async (data) => {
        try {
            const { clerkToken, pairingKey, telegramUserId } = data;
            let userId = null;



            if (clerkToken) {
                // Verify the token with Clerk (temporary session)
                const decoded = await clerkClient.verifyToken(clerkToken, {
                    clockSkewLeeway: 3600 // 1 hour in seconds
                });
                userId = decoded.sub;
            } else if (pairingKey) {
                // Verify via persistent pairing key
                userId = pairingKeys[pairingKey];
                if (!userId) {
                    throw new Error("Invalid or revoked Pairing Key.");
                }
                console.log(`[✓] Authenticaton Success via Persistent Key.`);
            }

            if (!userId) {
                throw new Error("Authentication failed: No user found.");
            }

            // Bridging identities: use Redis-backed helper for cluster-safe routing
            await setSocketUserId(socket.id, userId);
            if (telegramUserId) {
                await setSocketUserId(`${socket.id}_tg`, telegramUserId);

                // Persistently link Telegram ID to Clerk ID for routing
                if (telegramMappings[telegramUserId] !== userId) {
                    telegramMappings[telegramUserId] = userId;
                    saveJson(TELEGRAM_MAPPING_FILE, telegramMappings);
                    console.log(`[✓] Bridged identities mapped: Telegram(${telegramUserId}) -> Clerk(${userId})`);
                }
            }

            console.log(`[✓] Agent Registered: User ${userId} <-> Socket ${socket.id}`);
            socket.emit('registration_success', { status: 'connected', userId: userId });



            // Phase 8 & 12: Robust Cloud Command Backlog Delivery
            const pendingCommands = await getCommandBacklog(userId);
            if (pendingCommands && pendingCommands.length > 0) {
                console.log(`[*] Queueing ${pendingCommands.length} backlogged commands for delivery to User ${userId}...`);

                // Send each command with a unique ID for acknowledgement
                pendingCommands.forEach((cmd, index) => {
                    const deliveryId = `backlog_${Date.now()}_${index}`;
                    cmd.deliveryId = deliveryId;

                    setTimeout(() => {
                        console.log(`[R] Delivering backlogged command [${deliveryId}]: "${cmd.text}"`);
                        socket.emit('execute_command', cmd);
                    }, index * 1000);
                });

                // Clear the backlog ONLY when the agent acknowledges receipt
                socket.on('backlog_ack', async (data) => {
                    console.log(`[✓] Agent acked backlog receipt. Clearing queue for ${userId}.`);
                    await clearCommandBacklog(userId);
                });

                const firstChatId = pendingCommands[0].chatId;
                bot.sendMessage(firstChatId, `⚡ **Ryujin Agent Online.**\n\nSynchronizing ${pendingCommands.length} missed commands...`, { parse_mode: 'Markdown' }).catch(e => console.error(e));
            }

        } catch (err) {
            console.error(`[!] Clerk Auth Failed for Socket ${socket.id}:`, err.message);
            if (err.reason) console.error(`    Reason: ${err.reason}`);
            socket.emit('registration_error', { message: `Unauthorized: ${err.message}` });
        }
    });

    // The Desktop Agent sends a reply back to the Telegram User
    socket.on('send_telegram_reply', async (data) => {
        const { chatId, text } = data;
        try {
            // Apply escaping to prevent parsing errors from underscores in filenames/hostnames
            const safeText = escapeMarkdown(text);
            await bot.sendMessage(chatId, safeText, { parse_mode: 'Markdown' });
            console.log(`[->] Sent reply to ${chatId}: "${safeText}"`);

        } catch (err) {
            console.error(`[!] Failed to send reply to ${chatId}:`, err.message);
        }
    });

    // The Desktop Agent sends an image back to the Telegram User
    socket.on('send_telegram_photo', async (data) => {
        const { chatId, photoBuffer, caption } = data;
        try {
            const buffer = Buffer.from(photoBuffer, 'base64');
            const safeCaption = escapeMarkdown(caption);
            await bot.sendPhoto(chatId, buffer, { caption: safeCaption, parse_mode: 'Markdown' });
            console.log(`[->] Sent photo reply to ${chatId}`);
        } catch (err) {
            console.error(`[!] Failed to send photo to ${chatId}:`, err.message);
        }
    });

    // The Desktop Agent sends a document back to the Telegram User
    socket.on('send_telegram_document', async (data) => {
        const { chatId, documentBuffer, caption, filename } = data;
        try {
            const buffer = Buffer.from(documentBuffer, 'base64');
            const safeCaption = escapeMarkdown(caption);

            // Normalize filename: replace underscores and ensure it's not doubled
            // Ensure we don't accidentally double-up extensions like .pdf.pdf
            let safeFilename = filename ? filename.replace(/_/g, '-') : 'document';

            // Explicitly set content type based on extension to help Telegram
            const ext = path.extname(safeFilename).toLowerCase();
            let contentType = 'application/octet-stream';

            // If the bouncer receives a filename without an extension, we might add one, 
            // but if it has one, we should respect it.
            if (ext === '.pdf') contentType = 'application/pdf';
            else if (ext === '.zip') contentType = 'application/zip';
            else if (ext === '.txt') contentType = 'text/plain';
            else if (ext === '.jpg' || ext === '.jpeg') contentType = 'image/jpeg';
            else if (ext === '.png') contentType = 'image/png';

            // IMPORTANT: Some Telegram clients might append an extension if contentType doesn't match hints.
            // We ensure filename is provided as-is without the bouncer adding more.
            await bot.sendDocument(chatId, buffer, { caption: safeCaption, parse_mode: 'Markdown' }, { filename: safeFilename, contentType });
            console.log(`[->] Sent document reply to ${chatId}: ${safeFilename} (${contentType})`);
        } catch (err) {
            console.error(`[!] Failed to send document to ${chatId}:`, err.message);
        }
    });

    // Phase 10: Swarm Intelligence - Telemetry Capture (Redis-enabled)
    socket.on('system_telemetry', async (data) => {
        // Use the authenticated userId from secure Redis mapping
        const userId = await getSocketUserId(socket.id);
        if (userId) {
            const telemetry = {
                ...data,
                userId: userId, // Ensure the telemetry object carries the Clerk ID for routing
                lastSeen: Date.now(),
                socketId: socket.id
            };
            await updateFleetStatus(userId, socket.id, telemetry);
        }
    });

    // Phase 10: Swarm Intelligence - Peer Discovery
    socket.on('get_active_swarm', async (callback) => {
        try {
            const allTelemetry = await getFleetStatus();
            const now = Date.now();

            // Get the userId for this socket
            const myUserId = await getSocketUserId(socket.id);
            console.log(`[DEBUG] get_active_swarm called by socket ${socket.id} (user: ${myUserId})`);
            console.log(`[DEBUG] Current fleet status data count: ${allTelemetry.length}`);

            // Filter peers: must belong to same user, be online (last 2 mins), and NOT be this socket
            const onlinePeers = allTelemetry
                .filter(p => {
                    const isSameUser = p.userId === myUserId;
                    const isOnline = now - p.lastSeen < 120000;
                    const isDifferentSocket = p.socketId !== socket.id;
                    if (!isSameUser || !isOnline || !isDifferentSocket) {
                        console.log(`[DEBUG] Filtered out peer ${p.hostname} (socket: ${p.socketId}). SameUser: ${isSameUser} (val: ${p.userId}), Online: ${isOnline}, DiffSocket: ${isDifferentSocket}`);
                    }
                    return isSameUser && isOnline && isDifferentSocket;
                })
                .map(p => ({
                    hostname: p.hostname,
                    cpuLoad: p.cpuLoad,
                    memUsage: p.memUsage,
                    platform: p.platform,
                    sentinelMode: p.sentinelMode
                }));

            console.log(`[DEBUG] Returning ${onlinePeers.length} online peers:`, onlinePeers);
            callback({ success: true, peers: onlinePeers });
        } catch (e) {
            callback({ success: false, error: e.message });
        }
    });


    // Phase 10: Swarm Intelligence - Peer Delegation Relay
    socket.on('delegate_to_peer', async (payload, callback) => {
        try {
            const { targetHostname, task } = payload;
            const myUserId = socketToUser.get(socket.id);
            const allTelemetry = await getFleetStatus();

            // Find the agent with the matching hostname that is CURRENTLY online and belongs to the same user
            const targetEntry = allTelemetry.find(p => p.hostname === targetHostname && p.userId === myUserId && (Date.now() - p.lastSeen < 120000));


            if (!targetEntry || !targetEntry.socketId) {
                return callback({ success: false, error: `Target agent '${targetHostname}' is offline or not found.` });
            }

            console.log(`[SWARM] Relaying delegation: ${socket.id} -> ${targetHostname} (${targetEntry.socketId})`);

            // Forward the task to the target agent
            io.to(targetEntry.socketId).emit('peer_delegation', {
                sourceHostname: payload.sourceHostname || os.hostname(),
                task: task,
                timestamp: Date.now()
            });

            callback({ success: true, message: `Task delegated to ${targetHostname}` });
        } catch (e) {
            callback({ success: false, error: e.message });
        }
    });




    socket.on('disconnect', async () => {
        console.log(`[-] Agent Disconnected: ${socket.id}`);
        const userId = await getSocketUserId(socket.id);
        const telegramId = await getSocketUserId(`${socket.id}_tg`);

        await removeSocketUserId(socket.id);
        if (telegramId) await removeSocketUserId(`${socket.id}_tg`);

        console.log(`[✖] Cleaned up session for Socket ${socket.id}`);
    });
});

// --- Telegram Bot (The Bouncer / Frontend) ---
bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id.toString();
    const text = msg.text || msg.caption || "";
    const hasPhoto = msg.photo && msg.photo.length > 0;

    if (!text && !hasPhoto) return; // Ignore non-text/non-photo messages

    // Ignore system commands for general routing
    if (text.startsWith('/start') || text.startsWith('/login')) return;

    console.log(`[<-] Telegram Message from ${userId}: ${text || "[Media]"}`);

    let photoBuffer = null;
    if (hasPhoto) {
        try {
            // Get the highest resolution photo
            const fileId = msg.photo[msg.photo.length - 1].file_id;
            console.log(`[*] Downloading photo ${fileId}...`);

            const downloadDir = path.join(__dirname, 'temp_media');
            if (!fs.existsSync(downloadDir)) fs.mkdirSync(downloadDir);

            const filePath = await bot.downloadFile(fileId, downloadDir);
            const buffer = fs.readFileSync(filePath);
            photoBuffer = buffer.toString('base64');
            // Clean up the temp file
            fs.unlinkSync(filePath);
        } catch (err) {
            console.error(`[!] Failed to download photo:`, err.message);
        }
    }

    // PHASE 13: Identity Bridging & Mapping Update
    const allTelemetry = await getFleetStatus();
    const now = Date.now();

    // Find if this agent just registered a new identity pulse
    const activePulse = allTelemetry.find(p => p.userId && (now - p.lastSeen < 600000));

    // Check persistent mappings
    const persistentUserId = telegramMappings[userId];
    const targetUserId = persistentUserId || userId;

    // Filter agents by User ID.
    const userAgents = allTelemetry.filter(p => p.userId === targetUserId && (now - p.lastSeen < 600000));

    // Sort by most recently seen
    userAgents.sort((a, b) => b.lastSeen - a.lastSeen);

    // Find a socket that is ACTUALLY connected right now.
    // This is the source of truth for "Online" status.
    let socketId = null;
    console.log(`[DEBUG] Found ${userAgents.length} telemetry entries for user ${targetUserId} (Total Fleet: ${allTelemetry.length})`);
    for (const agent of userAgents) {
        if (io.sockets.sockets.has(agent.socketId)) {
            socketId = agent.socketId;
            console.log(`[DEBUG] Selected active socket for routing: ${socketId}`);
            break;
        } else {
            console.log(`[DEBUG] Agent telemetry found but socket ${agent.socketId} is not in active IO map.`);
        }
    }

    const commandPayload = {
        chatId: chatId,
        userId: userId,
        text: text,
        photoBuffer: photoBuffer,
        timestamp: Date.now()
    };

    if (socketId) {
        // PC is connected! Forward the command
        console.log(`[R] Routing command to Active Socket ${socketId} (User: ${persistentUserId || userId})...`);
        io.to(socketId).emit('execute_command', commandPayload);
    } else {
        // PC is Offline! Activate "Ghost" Bouncer AI
        const targetId = persistentUserId || userId;
        console.log(`[!] User ${targetId} is physically offline. Activating Ghost Agent Surfacing.`);

        try {
            // Send typing indicator
            bot.sendChatAction(chatId, 'typing').catch(() => { });

            console.log(`[GHOST] Identifying available Cloud AI...`);

            let model = null;
            let providerName = "";

            if (process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
                console.log(`[GHOST] Using Gemini 2.5 Flash (Modern preferred)`);
                const google = createGoogleGenerativeAI({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY });
                model = google('gemini-2.5-flash');
                providerName = "Gemini";
            } else if (process.env.ANTHROPIC_API_KEY) {
                console.log(`[GHOST] Using Claude 3.5 Haiku (Performance choice)`);
                const anthropic = createAnthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
                model = anthropic('claude-3-5-haiku-latest');
                providerName = "Anthropic";
            } else if (process.env.OPENAI_API_KEY) {
                console.log(`[GHOST] Using GPT-4o-mini (Fallback)`);
                const openai = createOpenAI({ apiKey: process.env.OPENAI_API_KEY });
                model = openai('gpt-4o-mini');
                providerName = "OpenAI";
            }

            if (!model) {
                console.error("[GHOST] ERROR: No AI API Keys found in environment (Gemini, Anthropic, or OpenAI).");
                return bot.sendMessage(chatId, "💤 **Ryujin Agent is offline.** (Cloud Ghost unavailable: No API Keys configured). Queueing command.");
            }

            const { text: aiResponse } = await generateText({
                model,
                system: `You are the 'Ghost' Cloud surrogate of Ryujin. The user's physical PC is currently DISCONNECTED or OFF. 
                
                RULES:
                1. Mention in your FIRST sentence that the laptop is offline and you are responding from the Cloud.
                2. You cannot open local files or run PC scripts.`,
                prompt: text || "[User sent media]",
                maxSteps: 1 // Keep it simple
            });

            console.log(`[GHOST] AI successfully responded via ${providerName}.`);
            await bot.sendMessage(chatId, `☁️ *Ghost Agent Active (${providerName})*\n\n${aiResponse}`, { parse_mode: 'Markdown' });

        } catch (error) {
            console.error("[GHOST] CRITICAL AI FAILURE:", error);
            const backlog = await getCommandBacklog(targetId);
            backlog.push(commandPayload);
            await saveCommandBacklog(targetId, backlog);
            await bot.sendMessage(chatId, "💤 **Ryujin Agent is offline**, and Cloud fallback failed. Command safely added to the boot queue.", { parse_mode: 'Markdown' });
        }
    }
});


// Handle /login / /start in Telegram to bridge identity
bot.onText(/\/(start|login)/, async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id.toString();
    const dashboardUrl = process.env.DASHBOARD_URL || "http://localhost:3000";
    const loginUrl = `${dashboardUrl}/settings?tid=${userId}`;

    await bot.sendMessage(
        chatId,
        `🔗 **Ryujin Identity Bridge**\n\nTo link your Telegram account to your Ryujin Central account, please click the link below and sign in:\n\n👉 [Login to Ryujin Central](${loginUrl})\n\n*(If you are a self-hosted user, use \`/pair_me\` instead)*`,
        { parse_mode: 'Markdown' }
    );
});

/**
 * PHASE 13: Native Pairing (Dashboard-Free)
 * Generate a persistent pairing key for a new agent.
 */
bot.onText(/\/pair_me/, async (msg) => {
    const chatId = msg.chat.id;
    const userId = msg.from.id.toString();

    // Generate a unique 16-char pairing key
    const crypto = require('crypto');
    const newKey = `ryu_${crypto.randomBytes(8).toString('hex')}`;

    // Link this key to the requester's identity (Redis-backed, survives restarts)
    await savePairingKey(newKey, userId);

    await bot.sendMessage(chatId, `🔑 **New Pairing Key Generated**\n\nAdd this to your Agent's \`.env.local\`:\n\n\`RYUJIN_PAIRING_KEY=${newKey}\`\n\nYour Agent will now be linked to this Telegram account!`, { parse_mode: 'Markdown' });
});

// Express Routes for Health Check and Future Web Dashboard
app.get('/health', (req, res) => {
    res.json({
        status: 'online',
        active_agents: activeAgents.size
    });
});

// Phase 10: Swarm Intelligence - Fleet Status API
app.get('/api/fleet-status', async (req, res) => {
    // Filter agents that have seen common pulse within 5 minutes
    const now = Date.now();
    const allTelemetry = await getFleetStatus();
    const fleet = allTelemetry.filter(agent => now - agent.lastSeen < 300000); // 5 mins
    res.json(fleet);
});



// Endpoint to link a persistent pairing key to a Clerk User
app.post('/api/pair-device', async (req, res) => {
    const { clerkToken, pairingKey } = req.body;

    if (!clerkToken || !pairingKey) {
        return res.status(400).json({ error: "Missing parameters" });
    }

    try {
        const decoded = await clerkClient.verifyToken(clerkToken);
        const userId = decoded.sub;

        if (!userId) throw new Error("Invalid user");

        // Link the key (Redis-backed, survives restarts)
        await savePairingKey(pairingKey, userId);

        console.log(`[+] Persistent Key Linked: ${pairingKey.substring(0, 8)}... <-> ${userId}`);
        res.json({ success: true, userId });
    } catch (err) {
        console.error("[!] Pairing API Failed:", err.message);
        res.status(401).json({ error: "Unauthorized" });
    }
});

// Endpoint to link a Telegram ID to a Clerk User
app.post('/api/link-telegram', async (req, res) => {
    const { clerkToken, telegramId } = req.body;

    if (!clerkToken || !telegramId) {
        return res.status(400).json({ error: "Missing parameters" });
    }

    try {
        const decoded = await clerkClient.verifyToken(clerkToken);
        const userId = decoded.sub;

        if (!userId) throw new Error("Invalid user");

        // Link the telegram identity (Redis-backed, survives restarts)
        await saveTelegramMapping(telegramId, userId);

        console.log(`[+] Telegram Linked: ${telegramId} <-> ${userId}`);
        res.json({ success: true, userId });
    } catch (err) {
        console.error("[!] Telegram Link API Failed:", err.message);
        res.status(401).json({ error: "Unauthorized" });
    }
});

// Final wildcard to ensure no HTML 404s reach the JSON-expecting dashboard
app.use((req, res) => {
    res.status(404).json({ error: `Not Found: ${req.method} ${req.url}` });
});

const serverInstance = server.listen(PORT, () => {
    console.log(`=========================================`);
    console.log(`🛡️ Ryujin Bouncer Server Online on ${PORT}`);
    console.log(`=========================================`);
});


// Robust error handling for Port Conflicts
serverInstance.on('error', (e) => {
    if (e.code === 'EADDRINUSE') {
        console.error(`=========================================`);
        console.error(`[!] CRITICAL: PORT ${PORT} IS ALREADY IN USE.`);
        console.error(`[!] Process is likely a zombie. Kill it and try again!`);
        console.error(`=========================================`);
        process.exit(1);
    }
});
