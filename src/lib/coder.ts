import { generateObject } from "ai";
import { openai } from "@ai-sdk/openai";
import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { z } from "zod";
import fs from "fs/promises";
import path from "path";
import os from "os";
import archiver from "archiver";
import * as dotenv from 'dotenv';
import { createWriteStream } from "fs";

// Ensure local environment variables are loaded
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });

/**
 * Zips a directory structure into an archive for Telegram delivery
 */
async function zipDirectory(sourceDir: string, outPath: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const output = createWriteStream(outPath);
        const archive = archiver("zip", { zlib: { level: 9 } });

        output.on("close", () => resolve());
        archive.on("error", (err: Error | any) => reject(err));

        archive.pipe(output);
        archive.directory(sourceDir, false); // false means put contents directly in root of zip
        archive.finalize();
    });
}

/**
 * Dynamically selects the best available coding model based on local .env configuration and user choice
 */
function getCodingModel(modelChoice?: string) {
    const hasAnthropic = !!process.env.ANTHROPIC_API_KEY;
    const hasOpenAI = !!process.env.OPENAI_API_KEY;

    if (modelChoice && typeof modelChoice === "string") {
        const choice = modelChoice.toLowerCase();

        if (choice.includes("gpt") || choice.includes("openai") || choice.includes("o1") || choice.includes("o3")) {
            if (!hasOpenAI) throw new Error(`You requested OpenAI model '${modelChoice}', but OPENAI_API_KEY is missing from .env.local`);

            // Default to 4o if only 'openai' is specified, otherwise use exact string
            const explicitModel = choice === "openai" ? "gpt-4o" : choice;
            console.log(`[CODER] User explicitly requested OpenAI model: ${explicitModel}`);
            return openai(explicitModel);
        }

        if (choice.includes("claude") || choice.includes("anthropic") || choice.includes("sonnet") || choice.includes("haiku") || choice.includes("opus")) {
            if (!hasAnthropic) throw new Error(`You requested Anthropic model '${modelChoice}', but ANTHROPIC_API_KEY is missing from .env.local`);

            // Default to latest sonnet if only 'anthropic' is specified, otherwise use exact string
            let explicitModel = choice === "anthropic" ? "claude-3-5-sonnet-latest" : choice;

            // Map friendly names to actual Anthropic API identifiers if needed
            if (choice === "sonnet") explicitModel = "claude-3-5-sonnet-latest";
            if (choice === "haiku") explicitModel = "claude-3-5-haiku-latest";
            if (choice === "opus") explicitModel = "claude-3-opus-latest";

            console.log(`[CODER] User explicitly requested Anthropic model: ${explicitModel}`);
            return anthropic(explicitModel);
        }

        if (choice.includes("gemini") || choice.includes("google")) {
            if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) throw new Error(`You requested Gemini model '${modelChoice}', but GOOGLE_GENERATIVE_AI_API_KEY is missing from .env.local`);

            // Default to 2.5 flash if only 'gemini' is specified, otherwise use exact string
            const explicitModel = choice === "gemini" || choice === "google" ? "gemini-2.5-flash" : choice;
            console.log(`[CODER] User explicitly requested Gemini model: ${explicitModel}`);
            return google(explicitModel);
        }
    }

    // Fallback logic if choice missing or key unavailable
    const hasGoogle = !!process.env.GOOGLE_GENERATIVE_AI_API_KEY;

    if (hasGoogle) {
        console.log(`[CODER] Selected Default Engine: Google (Gemini 2.5 Flash)`);
        return google("gemini-2.5-flash");
    } else if (hasAnthropic) {
        console.log(`[CODER] Selected Default Engine: Anthropic (Claude 3.5 Sonnet)`);
        return anthropic("claude-3-5-sonnet-latest");
    } else if (hasOpenAI) {
        console.log(`[CODER] Selected Default Engine: OpenAI (GPT-4o)`);
        return openai("gpt-4o");
    } else {
        throw new Error("No API Keys found for native code generation. Please configure GOOGLE_GENERATIVE_AI_API_KEY, ANTHROPIC_API_KEY or OPENAI_API_KEY in .env.local.");
    }
}

/**
 * Generates an entire project codebase natively and zips it
 */
export async function generateNativeProject(projectName: string, userPrompt: string, modelChoice?: "openai" | "anthropic"): Promise<{ success: boolean; zipPath?: string; targetDir?: string; error?: string }> {
    try {
        console.log(`[CODER] Generating codebase for: ${projectName}...`);

        // Define generation schema
        const codeSchema = z.object({
            files: z.array(z.object({
                filename: z.string().describe("The relative file path, e.g., 'index.html', 'src/app.js', 'package.json'"),
                content: z.string().describe("The complete, robust source code for this file.")
            })).describe("The array of files that make up the entire codebase.")
        });

        // Setup base directory
        const desktopDir = path.join(os.homedir(), "Desktop", "Ryujin_Projects");
        await fs.mkdir(desktopDir, { recursive: true });

        const timestamp = Date.now();
        const safeName = projectName.replace(/[^a-z0-9-_]/gi, '_').toLowerCase() + "_" + timestamp;
        const projectDir = path.join(desktopDir, safeName);
        await fs.mkdir(projectDir, { recursive: true });

        // Select the model (Anthropic > OpenAI fallback)
        const model = getCodingModel(modelChoice);

        // Native Headless Generation
        const result = await generateObject({
            model,
            schema: codeSchema,
            system: `You are an elite, senior-level software architect and full-stack engineer.
            The user is asking you to build a software project from scratch.
            You must output a complete, working codebase divided into files.
            
            RULES:
            1. Output FULL CODE. Do not use placeholders like "// implement here".
            2. If writing HTML/CSS/JS, ensure it is responsive and modern.
            3. Include a detailed README.md explaining how to run the project.
            4. Make sure all files exist within the same logical root directory.`,
            prompt: `Build the following project:\n\n${userPrompt}`,
        });

        // Write files to disk
        console.log(`[CODER] Generation complete. Writing ${result.object.files.length} files to disk...`);
        for (const file of result.object.files) {
            const absolutePath = path.join(projectDir, file.filename);

            // Ensure subdirectories exist (e.g., if filename is "src/utils/index.js")
            await fs.mkdir(path.dirname(absolutePath), { recursive: true });

            await fs.writeFile(absolutePath, file.content, "utf8");
            console.log(`[CODER] Wrote: ${file.filename}`);
        }

        // Zip the package for Telegram delivery
        console.log(`[CODER] Zipping project...`);
        const zipPath = `${projectDir}.zip`;
        await zipDirectory(projectDir, zipPath);

        console.log(`[CODER] Success! Code base packaged at ${zipPath}`);
        return { success: true, zipPath, targetDir: projectDir };

    } catch (error: any) {
        console.error("[CODER] Native generation failed:", error);
        return { success: false, error: error.message };
    }
}
