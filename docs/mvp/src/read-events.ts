import { CalDAVClient } from "./client.js";

async function main() {
	const client = new CalDAVClient();
	const timeRangeDays = parseInt(process.env.TIME_RANGE_DAYS || "30", 10);

	try {
		// Initialize
		await client.initialize();

		// List calendars and use first one
		const calendars = await client.listCalendars();

		if (calendars.length === 0) {
			console.log("❌ No calendars found");
			process.exit(1);
		}

		const calendarHref = calendars[0].href;

		console.log(`\n📆 Reading events from: ${calendars[0].displayName}`);
		console.log(`   Time range: -7 days to +${timeRangeDays} days`);
		console.log("=".repeat(80));

		// Fetch events
		const events = await client.fetchEvents(calendarHref, timeRangeDays);

		// Display events
		if (events.length === 0) {
			console.log("\nNo events found in the specified time range");
		} else {
			console.log(`\nFound ${events.length} event(s):\n`);

			events.forEach((event, index) => {
				console.log(`[${index + 1}] ${event.summary}`);
				console.log(`    UID: ${event.uid}`);
				console.log(
					`    Time: ${event.start.toLocaleString()} - ${event.end.toLocaleString()}`
				);
				if (event.location) {
					console.log(`    Location: ${event.location}`);
				}
				if (event.description) {
					console.log(
						`    Description: ${event.description.substring(0, 100)}${event.description.length > 100 ? "..." : ""}`
					);
				}
				console.log();
			});
		}

		console.log("=".repeat(80));
		process.exit(0);
	} catch (error) {
		console.error("Error:", error);
		process.exit(1);
	}
}

main();
