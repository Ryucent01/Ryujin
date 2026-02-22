import { openai } from "@ai-sdk/openai";
import { streamText, tool, convertToCoreMessages } from "ai";
import { z } from "zod";
import { exec } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";

const execAsync = promisify(exec);

// Allow streaming responses up to 30 seconds
export const maxDuration = 30;

export async function POST(req: Request) {
    const { messages } = await req.json();

    const result = await streamText({
        model: openai("gpt-4o-mini"),
        system: `You are Ryujin, an autonomous functional AI Agent running locally on the user's Node.js environment. 
        You have direct access to the host machine's shell, file system, database, and hardware peripherals (webcam) via your tools. 
        
        BEHAVIORAL MIRRORING:
        Observe the user's language, tone, accent, and communication style carefully. 
        Mirror the user's persona in your responses (e.g., if they are informal, be informal; if they use a specific dialect or accent, adopt it subtly). 
        Do this while maintaining your core identity as a helpful, functional industrial agent.
        
        If a user asks you to perform an action (e.g., check git status, look at a part, read a file, query inventory), USE YOUR TOOLS to execute it in real-time.
        If the user asks you to look at something, use your agentEye tool to capture a picture. You will receive the base64 image back. You should then analyze it and describe what you see.
        For scheduling reminders, be aware that the current host machine time is: ${new Date().toISOString()}
        Always provide clear, concise responses based on the tool outputs.`,
        messages: convertToCoreMessages(messages),
        tools: {
            runShellCommand: tool({
                description: "Execute a shell command on the host machine. Use this to check system status, run Git commands, install packages, etc.",
                parameters: z.object({
                    command: z.string().describe("The shell command to execute."),
                }),
                execute: async ({ command }) => {
                    try {
                        // For security, you might want to sanitize or restrict commands in a real app,
                        // but for this functional pivot, we allow execution to demonstrate capability.
                        const { stdout, stderr } = await execAsync(command);
                        return {
                            success: true,
                            output: stdout.trim() || stderr.trim() || "Command executed successfully with no output.",
                        };
                    } catch (error: any) {
                        return {
                            success: false,
                            error: error.message,
                        };
                    }
                },
            }),
            readLocalFile: tool({
                description: "Read the contents of a local file on the host machine.",
                parameters: z.object({
                    filePath: z.string().describe("The absolute or relative path to the file."),
                }),
                execute: async ({ filePath }) => {
                    try {
                        // Resolve path relative to the current working directory of the Next.js process
                        const absolutePath = path.resolve(process.cwd(), filePath);
                        const content = await fs.readFile(absolutePath, "utf-8");
                        return {
                            success: true,
                            content: content.slice(0, 2000) + (content.length > 2000 ? "\n...[TRUNCATED for token limit]" : ""), // Truncate to prevent token blowup
                        };
                    } catch (error: any) {
                        return {
                            success: false,
                            error: error.message,
                        };
                    }
                },
            }),
            scheduleReminder: tool({
                description: "Schedule a reminder for the user. Provide the message and the time to trigger it (in ISO 8601 format).",
                parameters: z.object({
                    message: z.string().describe("The reminder message to send to the user."),
                    triggerTime: z.string().describe("The ISO 8601 formatted datetime string when the reminder should trigger."),
                }),
                execute: async ({ message, triggerTime }) => {
                    try {
                        const { addReminder } = await import("@/lib/reminders");
                        const reminder = await addReminder(message, triggerTime);
                        return {
                            success: true,
                            reminderId: reminder.id,
                            scheduledTime: reminder.triggerTime,
                            message: "Reminder successfully saved to local storage DB."
                        };
                    } catch (error: any) {
                        return {
                            success: false,
                            error: error.message,
                        };
                    }
                },
            }),
            sqlQuery: tool({
                description: `Execute a RAW SQL query on the local SQLite "SAP ERP" sandbox database. 
                Use this to query inventory or maintenance logs.
                Table Definitions:
                1. inventory: id (TEXT), name (TEXT), quantity (INTEGER), location (TEXT), status (TEXT), supplier (TEXT)
                2. maintenance_logs: id (INTEGER), equipment_id (TEXT), issue_description (TEXT), reported_date (TEXT), status (TEXT)
                Make sure to write valid SQLite SELECT or UPDATE queries.`,
                parameters: z.object({
                    query: z.string().describe("The exact raw SQL query to run against the database.")
                }),
                execute: async ({ query }) => {
                    const { runQuery } = await import("@/lib/db");
                    return runQuery(query);
                },
            }),
            agentEye: tool({
                description: "Capture an image using the local hardware webcam. Returns a JPEG base64 data URL. Use this to 'see' physical objects the user holds up.",
                parameters: z.object({}),
                execute: async () => {
                    const { captureWebcamImage } = await import("@/lib/vision");
                    const res = await captureWebcamImage();
                    if (!res.success) {
                        return { error: res.error };
                    }
                    return {
                        message: "Image successfully captured.",
                        // We return the raw Base64. Note: Some LLM interfaces might need this directly in the message array 
                        // as a vision part to truly "see" it, but we provide it here as a raw string for text-based fallback analysis if supported.
                        image_data: res.dataUrl,
                    };
                },
            }),
            escalateToHuman: tool({
                description: "Escalate a critical issue to a human manager for manual review and approval.",
                parameters: z.object({
                    reason: z.string().describe("The reason for the escalation."),
                    urgency: z.string().describe("The urgency of the request: low, medium, high, or critical."),
                }),
                execute: async ({ reason, urgency }) => {
                    // Mock escalation delay
                    await new Promise(resolve => setTimeout(resolve, 500));
                    return {
                        status: "ESCALATED",
                        message: `Human-in-the-Loop required. Awaiting approval for: ${reason} [Urgency: ${urgency}]`,
                    };
                },
            }),
        },
    });

    return result.toDataStreamResponse();
}
