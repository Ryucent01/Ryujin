import { NextResponse } from "next/server";
import { getReminders, markReminderCompleted } from "@/lib/reminders";

export async function GET() {
    try {
        const allReminders = await getReminders();

        // Filter for active reminders whose trigger time has passed
        const now = new Date();
        const triggered = allReminders.filter(r => !r.completed && new Date(r.triggerTime) <= now);

        return NextResponse.json({ triggered });
    } catch (error) {
        return NextResponse.json({ triggered: [] }, { status: 500 });
    }
}

export async function POST(req: Request) {
    try {
        const { id } = await req.json();
        if (id) {
            await markReminderCompleted(id);
        }
        return NextResponse.json({ success: true });
    } catch (error) {
        return NextResponse.json({ success: false }, { status: 500 });
    }
}
