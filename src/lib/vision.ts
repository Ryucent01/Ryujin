import NodeWebcam from "node-webcam";
import path from "path";
import fs from "fs/promises";

// Configuration for the webcam
const opts = {
    width: 1280,
    height: 720,
    quality: 100,
    delay: 0,
    saveShots: true,
    output: "jpeg" as const,
    device: false,
    callbackReturn: "location" as const,
    verbose: false
} as any;

const Webcam = NodeWebcam.create(opts);
const capturePath = "agent_eye_temp"; // Using relative path to avoid space quoting issues on Windows

export async function captureWebcamImage(): Promise<{ success: boolean; dataUrl?: string; error?: string }> {
    return new Promise((resolve) => {
        (Webcam as any).capture(capturePath, async (err: any, data: string) => {
            if (err) {
                console.error("Camera capture failed:", err);
                resolve({ success: false, error: err.message || "Failed to capture image" });
                return;
            }

            try {
                // Read the saved file and convert it to Base64 so the LLM can see it
                const fileBuf = await fs.readFile(data);
                const base64 = fileBuf.toString("base64");
                const dataUrl = `data:image/jpeg;base64,${base64}`;

                // We successfully processed the image, clean up the temp file
                await fs.unlink(data).catch(() => { });

                resolve({ success: true, dataUrl });
            } catch (fsErr: any) {
                resolve({ success: false, error: "Failed to process image buffer: " + fsErr.message });
            }
        });
    });
}
