import { CalDAVClient } from "./client.js";

export class CalDAVTester {
	private client: CalDAVClient;
	private testEventUid: string | null = null;

	constructor() {
		this.client = new CalDAVClient();
	}

	/**
	 * 运行所有测试
	 */
	async runAllTests(): Promise<void> {
		console.log("🚀 Starting CalDAV MVP Tests\n");
		console.log("=".repeat(60) + "\n");

		try {
			// Test 1: 连接
			await this.testConnection();

			// Test 2: 列出日历
			const calendars = await this.testListCalendars();

			// Test 3: 读取事件
			await this.testReadEvents(calendars[0].href);

			// Test 4: 创建事件
			await this.testCreateEvent(calendars[0].href);

			// Test 5: 读取新创建的事件
			if (this.testEventUid) {
				await this.testReadNewEvent(calendars[0].href);
			}

			// Test 6: 更新事件
			if (this.testEventUid) {
				await this.testUpdateEvent(calendars[0].href);
			}

			// Test 7: 删除事件
			if (this.testEventUid) {
				await this.testDeleteEvent(calendars[0].href);
			}

			console.log("=".repeat(60));
			console.log("✅ All tests completed successfully!\n");
		} catch (error) {
			console.error("\n" + "=".repeat(60));
			console.error("❌ Test failed:");
			console.error(error);
			console.error("=".repeat(60) + "\n");
			throw error;
		}
	}

	/**
	 * 测试 1: 连接到 iCloud CalDAV
	 */
	private async testConnection(): Promise<void> {
		console.log("📝 Test 1: Connection");
		console.log("-".repeat(60));

		await this.client.initialize();
		console.log();
	}

	/**
	 * 测试 2: 列出所有日历
	 */
	private async testListCalendars(): Promise<any> {
		console.log("📝 Test 2: List Calendars");
		console.log("-".repeat(60));

		const calendars = await this.client.listCalendars();

		console.log("Calendars:");
		calendars.forEach((cal: any, index: number) => {
			console.log(`  ${index + 1}. ${cal.displayName} ${cal.isPrimary ? "(Primary)" : ""}`);
			console.log(`     HREF: ${cal.href}`);
			if (cal.color) {
				console.log(`     Color: ${cal.color}`);
			}
			console.log(`     Components: ${cal.components?.join(", ") || "N/A"}`);
		});
		console.log();

		// 选择支持 VEVENT 的日历
		const eventCalendars = calendars.filter(
			(cal: any) => cal.components?.includes("VEVENT")
		);

		if (eventCalendars.length === 0) {
			throw new Error("No calendar supporting VEVENT found");
		}

		console.log(`  Using calendar: ${eventCalendars[0].displayName} for event tests\n`);

		return eventCalendars; // Return calendars that support VEVENT
	}

	/**
	 * 测试 3: 读取日历事件
	 */
	private async testReadEvents(calendarHref: string): Promise<void> {
		console.log("📝 Test 3: Read Calendar Events");
		console.log("-".repeat(60));

		const events = await this.client.fetchEvents(calendarHref, 7);

		if (events.length === 0) {
			console.log("  No events found in the time range");
		} else {
			console.log(`  Found ${events.length} event(s):`);
			events.slice(0, 5).forEach((event, index) => {
				console.log(`  ${index + 1}. ${event.summary}`);
				console.log(
					`     Time: ${event.start.toLocaleString()} - ${event.end.toLocaleString()}`
				);
				if (event.location) {
					console.log(`     Location: ${event.location}`);
				}
			});

			if (events.length > 5) {
				console.log(`  ... and ${events.length - 5} more`);
			}
		}
		console.log();
	}

	/**
	 * 测试 4: 创建测试事件
	 */
	private async testCreateEvent(calendarHref: string): Promise<void> {
		console.log("📝 Test 4: Create Test Event");
		console.log("-".repeat(60));

		const now = new Date();
		const startTime = new Date(now);
		startTime.setHours(now.getHours() + 1);

		const endTime = new Date(startTime);
		endTime.setHours(startTime.getHours() + 1);

		const testEvent = await this.client.createEvent(calendarHref, {
			summary: "MVP Test Event",
			description: "This is a test event created by TaskNotes CalDAV MVP",
			start: startTime,
			end: endTime,
			location: "Virtual",
		});

		this.testEventUid = testEvent.uid;
		console.log(`  Event created at: ${testEvent.start.toLocaleString()}`);
		console.log();
	}

	/**
	 * 测试 5: 读取新创建的事件
	 */
	private async testReadNewEvent(calendarHref: string): Promise<void> {
		console.log("📝 Test 5: Read Newly Created Event");
		console.log("-".repeat(60));

		if (!this.testEventUid) {
			console.log("  Skipped: No test event UID available");
			console.log();
			return;
		}

		const events = await this.client.fetchEvents(calendarHref, 7);
		const testEvent = events.find((e) => e.uid === this.testEventUid);

		if (testEvent) {
			console.log(`  ✅ Found test event: ${testEvent.summary}`);
			console.log(`  Description: ${testEvent.description}`);
			console.log(`  Location: ${testEvent.location}`);
		} else {
			console.log(`  ❌ Test event not found in calendar`);
		}
		console.log();
	}

	/**
	 * 测试 6: 更新事件
	 */
	private async testUpdateEvent(calendarHref: string): Promise<void> {
		console.log("📝 Test 6: Update Test Event");
		console.log("-".repeat(60));

		if (!this.testEventUid) {
			console.log("  Skipped: No test event UID available");
			console.log();
			return;
		}

		const updatedEvent = await this.client.updateEvent(calendarHref, this.testEventUid, {
			summary: "MVP Test Event (Updated)",
			description: "This event has been updated by TaskNotes CalDAV MVP",
		});

		console.log(`  ✅ Event updated to: ${updatedEvent.summary}`);
		console.log();
	}

	/**
	 * 测试 7: 删除测试事件
	 */
	private async testDeleteEvent(calendarHref: string): Promise<void> {
		console.log("📝 Test 7: Delete Test Event");
		console.log("-".repeat(60));

		if (!this.testEventUid) {
			console.log("  Skipped: No test event UID available");
			console.log();
			return;
		}

		await this.client.deleteEvent(calendarHref, this.testEventUid);
		this.testEventUid = null;
		console.log();
	}
}
