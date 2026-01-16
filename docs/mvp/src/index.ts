import { CalDAVTester } from "./tester.js";

async function main() {
	const tester = new CalDAVTester();

	try {
		await tester.runAllTests();
		process.exit(0);
	} catch (error) {
		console.error("Fatal error:", error);
		process.exit(1);
	}
}

main();
