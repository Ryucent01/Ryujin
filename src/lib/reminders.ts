import fs from "fs/promises";
import path from "path";
import { v4 as uuidv4 } from "uuid";

export type Reminder = {
    id: string;
    message: string;
    triggerTime: string; // ISO String
    completed: boolean;
    telegramChatId?: number;
};

const DB_FILE = path.resolve(process.cwd(), "reminders.json");

export async function getReminders(): Promise<Reminder[]> {
    try {
        const data = await fs.readFile(DB_FILE, "utf-8");
        return JSON.parse(data);
    } catch (e: any) {
        if (e.code === "ENOENT") {
            return []; // Return empty array if file doesn't exist
        }
        throw e;
    }
}

export async function addReminder(message: string, triggerTime: string, telegramChatId?: number): Promise<Reminder> {
    const reminders = await getReminders();
    const newReminder: Reminder = {
        id: uuidv4(),
        message,
        triggerTime,
        completed: false,
        telegramChatId,
    };

    reminders.push(newReminder);
    await fs.writeFile(DB_FILE, JSON.stringify(reminders, null, 2));

    return newReminder;
}

export async function markReminderCompleted(id: string): Promise<void> {
    const reminders = await getReminders();
    const index = reminders.findIndex(r => r.id === id);
    if (index > -1) {
        reminders[index].completed = true;
        await fs.writeFile(DB_FILE, JSON.stringify(reminders, null, 2));
    }
}
