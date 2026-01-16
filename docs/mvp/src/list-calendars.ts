import { CalDAVClient } from "./client.js";

async function main() {
	const client = new CalDAVClient();

	try {
		// Initialize
		await client.initialize();

		// List calendars
		const calendars = await client.listCalendars();

		// Display all calendars
		console.log("Available Calendars:");
		console.log("=".repeat(80));
		calendars.forEach((cal, index) => {
			console.log(`\n[${index + 1}] ${cal.displayName} ${cal.isPrimary ? "(Primary)" : ""}`);
			console.log(`    HREF: ${cal.href}`);
			if (cal.description) {
				console.log(`    Description: ${cal.description}`);
			}
			if (cal.color) {
				console.log(`    Color: ${cal.color}`);
			}
		});
		console.log("\n" + "=".repeat(80));

		process.exit(0);
	} catch (error) {
		console.error("Error:", error);
		process.exit(1);
	}
}

main();
