import { CalDAVClient } from "./client.js";

async function main() {
	const client = new CalDAVClient();
	const syncIntervalMs = parseInt(process.env.SYNC_INTERVAL_MS || "300000", 10);
	const timeRangeDays = parseInt(process.env.TIME_RANGE_DAYS || "30", 10);

	console.log("🔄 Starting Sync Test");
	console.log(`   Sync interval: ${syncIntervalMs}ms (${syncIntervalMs / 1000}s)`);
	console.log(`   Time range: -7 days to +${timeRangeDays} days`);
	console.log("=".repeat(80) + "\n");

	try {
		// Initialize
		await client.initialize();

		// List calendars
		const calendars = await client.listCalendars();

		if (calendars.length === 0) {
			console.log("❌ No calendars found");
			process.exit(1);
		}

		// Track event counts
		let lastEventCount = 0;
		let syncCount = 0;

		// Sync function
		const sync = async () => {
			syncCount++;
			console.log(`\n📊 Sync #${syncCount} - ${new Date().toLocaleString()}`);
			console.log("-".repeat(80));

			const calendarHref = calendars[0].href;
			const events = await client.fetchEvents(calendarHref, timeRangeDays);

			console.log(`   Total events: ${events.length}`);

			// Show changes
			if (events.length !== lastEventCount) {
				const diff = events.length - lastEventCount;
				console.log(`   ⚠️  Change detected: ${diff > 0 ? "+" : ""}${diff} events`);
			} else {
				console.log(`   ✅ No changes`);
			}

			// Show recent events
			if (events.length > 0) {
				console.log("\n   Recent events:");
				events.slice(0, 3).forEach((event, index) => {
					console.log(`   ${index + 1}. ${event.summary}`);
					console.log(`      ${event.start.toLocaleString()}`);
				});

				if (events.length > 3) {
					console.log(`   ... and ${events.length - 3} more`);
				}
			}

			lastEventCount = events.length;
			console.log("\n" + "=".repeat(80));
		};

		// Initial sync
		await sync();

		// Set up periodic sync
		console.log(`\n⏱️  Syncing every ${syncIntervalMs / 1000}s...`);
		console.log("💡 Make changes in your Apple Calendar app to see them reflected here");
		console.log("Press Ctrl+C to stop\n");

		const syncTimer = setInterval(async () => {
			try {
				await sync();
			} catch (error) {
				console.error("❌ Sync error:", error);
			}
		}, syncIntervalMs);

		// Handle graceful shutdown
		process.on("SIGINT", () => {
			console.log("\n\n🛑 Stopping sync...");
			clearInterval(syncTimer);
			console.log("✅ Stopped");
			process.exit(0);
		});

		// Keep running
		await new Promise(() => {});
	} catch (error) {
		console.error("Error:", error);
		process.exit(1);
	}
}

main();
