import { CalDAVClient } from "./client.js";

async function main() {
	const client = new CalDAVClient();

	try {
		// Initialize
		await client.initialize();

		// List calendars
		const calendars = await client.listCalendars();

		if (calendars.length === 0) {
			console.log("❌ No calendars found");
			process.exit(1);
		}

		// Use first calendar or specified one
		const calendarName = process.env.TEST_CALENDAR_NAME;
		let targetCalendar = calendars[0];

		if (calendarName) {
			const found = calendars.find((cal) => cal.displayName === calendarName);
			if (found) {
				targetCalendar = found;
			} else {
				console.log(`⚠️  Calendar "${calendarName}" not found, using first calendar`);
			}
		}

		console.log(`\n📅 Creating event in: ${targetCalendar.displayName}\n`);

		// Create test event
		const now = new Date();
		const startTime = new Date(now);
		startTime.setHours(now.getHours() + 1);

		const endTime = new Date(startTime);
		endTime.setHours(startTime.getHours() + 1);

		const event = await client.createEvent(targetCalendar.href, {
			summary: "MVP Test Event",
			description: "This is a test event created by TaskNotes CalDAV MVP",
			start: startTime,
			end: endTime,
			location: "Virtual",
		});

		console.log("✅ Event created successfully!");
		console.log(`   Summary: ${event.summary}`);
		console.log(`   UID: ${event.uid}`);
		console.log(`   Time: ${event.start.toLocaleString()}`);
		console.log(`   End: ${event.end.toLocaleString()}\n`);

		// Optionally read it back
		console.log("📖 Reading back the event to verify...");
		const events = await client.fetchEvents(targetCalendar.href, 2);
		const createdEvent = events.find((e) => e.uid === event.uid);

		if (createdEvent) {
			console.log("✅ Event verified in calendar");
		} else {
			console.log("⚠️  Event not found immediately after creation (may need sync)");
		}

		console.log("\n💡 Tip: Check your Apple Calendar app to see the new event");
		process.exit(0);
	} catch (error) {
		console.error("Error:", error);
		process.exit(1);
	}
}

main();
