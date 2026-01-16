import { createDAVClient } from "tsdav";
import dotenv from "dotenv";

dotenv.config();

interface Calendar {
	href: string;
	displayName: string;
	description?: string;
	color?: string;
	isPrimary: boolean;
}

interface Event {
	uid: string;
	summary: string;
	description?: string;
	start: Date;
	end: Date;
	location?: string;
	status?: string;
}

export class CalDAVClient {
	private client: any = null;

	/**
	 * 初始化 CalDAV 客户端
	 */
	async initialize(): Promise<void> {
		const username = process.env.APPLE_ID;
		const password = process.env.APPLE_APP_PASSWORD;

		if (!username || !password) {
			throw new Error(
				"Missing credentials. Please set APPLE_ID and APPLE_APP_PASSWORD in .env file"
			);
		}

		if (password === "xxxx-xxxx-xxxx-xxxx") {
			throw new Error(
				"Please configure your actual Apple ID and app-specific password in .env file"
			);
		}

		console.log("🔐 Connecting to iCloud CalDAV...");

		this.client = await createDAVClient({
			serverUrl: "https://caldav.icloud.com",
			credentials: {
				username,
				password,
			},
			authMethod: "Basic",
			defaultAccountType: "caldav",
		});

		console.log("✅ Connected to iCloud CalDAV successfully\n");
	}

	/**
	 * 获取所有日历
	 */
	async listCalendars(): Promise<Calendar[]> {
		if (!this.client) {
			throw new Error("Client not initialized");
		}

		console.log("📅 Fetching calendars...");

		const calendars = await this.client.fetchCalendars();

		const formattedCalendars: Calendar[] = calendars.map((cal: any) => ({
			href: cal.href,
			displayName: cal.displayName || "Untitled",
			description: cal.description,
			color: cal.color,
			isPrimary: cal.isPrimary || false,
		}));

		console.log(`✅ Found ${formattedCalendars.length} calendar(s)\n`);

		return formattedCalendars;
	}

	/**
	 * 从指定日历获取事件
	 */
	async fetchEvents(calendarHref: string, timeRangeDays: number = 30): Promise<Event[]> {
		if (!this.client) {
			throw new Error("Client not initialized");
		}

		console.log(`📆 Fetching events from calendar...`);

		const now = new Date();
		const startTime = new Date(now);
		startTime.setDate(now.getDate() - 7); // Past 7 days

		const endTime = new Date(now);
		endTime.setDate(now.getDate() + timeRangeDays); // Next N days

		const events = await this.client.fetchCalendarObjects({
			calendarUrl: calendarHref,
			timeRange: {
				start: startTime,
				end: endTime,
			},
		});

		console.log(`✅ Found ${events.length} event(s)\n`);

		return events.map((e: any) => ({
			uid: e.uid,
			summary: e.summary || "No title",
			description: e.description,
			start: new Date(e.start),
			end: new Date(e.end),
			location: e.location,
			status: e.status,
		}));
	}

	/**
	 * 创建测试事件
	 */
	async createEvent(
		calendarHref: string,
		eventData: {
			summary: string;
			description?: string;
			start: Date;
			end: Date;
			location?: string;
		}
	): Promise<Event> {
		if (!this.client) {
			throw new Error("Client not initialized");
		}

		console.log(`➕ Creating event: ${eventData.summary}...`);

		const created = await this.client.createCalendarObject({
			calendarUrl: calendarHref,
			iCalendarString: this.generateICS(eventData),
			filename: `${Date.now()}.ics`,
		});

		console.log(`✅ Event created with UID: ${created.uid}\n`);

		return {
			uid: created.uid,
			summary: eventData.summary,
			description: eventData.description,
			start: eventData.start,
			end: eventData.end,
			location: eventData.location,
		};
	}

	/**
	 * 删除事件
	 */
	async deleteEvent(calendarHref: string, eventUid: string): Promise<void> {
		if (!this.client) {
			throw new Error("Client not initialized");
		}

		console.log(`🗑️  Deleting event: ${eventUid}...`);

		// 获取事件对象
		const events = await this.client.fetchCalendarObjects({
			calendarUrl: calendarHref,
		});

		const eventToDelete = events.find((e: any) => e.uid === eventUid);

		if (!eventToDelete) {
			throw new Error(`Event ${eventUid} not found`);
		}

		await this.client.deleteCalendarObject({
			calendarUrl: calendarHref,
			calendarObject: eventToDelete,
		});

		console.log(`✅ Event deleted\n`);
	}

	/**
	 * 更新事件
	 */
	async updateEvent(
		calendarHref: string,
		eventUid: string,
		updates: {
			summary?: string;
			description?: string;
			start?: Date;
			end?: Date;
			location?: string;
		}
	): Promise<Event> {
		if (!this.client) {
			throw new Error("Client not initialized");
		}

		console.log(`✏️  Updating event: ${eventUid}...`);

		// 获取当前事件
		const events = await this.client.fetchCalendarObjects({
			calendarUrl: calendarHref,
		});

		const eventToUpdate = events.find((e: any) => e.uid === eventUid);

		if (!eventToUpdate) {
			throw new Error(`Event ${eventUid} not found`);
		}

		// 合并更新数据
		const updatedData = {
			summary: updates.summary || eventToUpdate.summary,
			description: updates.description || eventToUpdate.description,
			start: updates.start || new Date(eventToUpdate.start),
			end: updates.end || new Date(eventToUpdate.end),
			location: updates.location || eventToUpdate.location,
		};

		await this.client.updateCalendarObject({
			calendarUrl: calendarHref,
			iCalendarString: this.generateICS({
				...updatedData,
				uid: eventUid,
			} as any),
			etag: eventToUpdate.etag,
		});

		console.log(`✅ Event updated\n`);

		return {
			uid: eventUid,
			...updatedData,
		};
	}

	/**
	 * 生成 iCalendar 字符串
	 */
	private generateICS(eventData: any): string {
		const formatDate = (date: Date) => {
			return date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
		};

		const uid = eventData.uid || `${Date.now()}@tasknotes-mvp`;

		return `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//TaskNotes CalDAV MVP//EN
CALSCALE:GREGORIAN
METHOD:PUBLISH
BEGIN:VEVENT
UID:${uid}
SUMMARY:${eventData.summary}
${eventData.description ? `DESCRIPTION:${eventData.description}` : ""}
DTSTART:${formatDate(eventData.start)}
DTEND:${formatDate(eventData.end)}
${eventData.location ? `LOCATION:${eventData.location}` : ""}
STATUS:CONFIRMED
END:VEVENT
END:VCALENDAR`;
	}
}
