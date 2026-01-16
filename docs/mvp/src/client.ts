import { createDAVClient } from "tsdav";
import dotenv from "dotenv";

dotenv.config();

interface Calendar {
	href: string;
	displayName: string;
	description?: string;
	color?: string;
	isPrimary: boolean;
	components: string[];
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
			href: cal.url,
			displayName: cal.displayName || "Untitled",
			description: cal.description,
			color: cal.calendarColor,
			isPrimary: cal.isPrimary || false,
			components: cal.components || [],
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
			calendar: { url: calendarHref },
			timeRange: {
				start: startTime.toISOString(),
				end: endTime.toISOString(),
			},
		});

		console.log(`✅ Found ${events.length} event(s)\n`);

		return events.map((e: any) => this.parseCalendarObject(e));
	}

	/**
	 * 解析日历对象为事件
	 */
	private parseCalendarObject(calObject: any): Event {
		// tsdav 返回的是原始 ICS 数据，需要解析
		const data = calObject.data || "";
		const uid = this.extractICSField(data, "UID") || calObject.uid || "";
		const summary = this.extractICSField(data, "SUMMARY") || "No title";
		const description = this.extractICSField(data, "DESCRIPTION");
		const location = this.extractICSField(data, "LOCATION");
		const status = this.extractICSField(data, "STATUS");
		const dtstart = this.extractICSField(data, "DTSTART");
		const dtend = this.extractICSField(data, "DTEND");

		return {
			uid,
			summary,
			description,
			start: this.parseICSDate(dtstart) || new Date(),
			end: this.parseICSDate(dtend) || new Date(),
			location,
			status,
		};
	}

	/**
	 * 从 ICS 数据中提取字段
	 */
	private extractICSField(icsData: string, fieldName: string): string | undefined {
		const regex = new RegExp(`^${fieldName}(?:;[^:]*)?:(.*)$`, "m");
		const match = icsData.match(regex);
		return match ? match[1].trim() : undefined;
	}

	/**
	 * 解析 ICS 日期格式
	 */
	private parseICSDate(dateStr: string | undefined): Date | null {
		if (!dateStr) return null;
		// 处理格式如 20250116T120000Z 或 20250116
		const cleaned = dateStr.replace(/[^0-9TZ]/g, "");
		if (cleaned.length >= 8) {
			const year = parseInt(cleaned.substring(0, 4));
			const month = parseInt(cleaned.substring(4, 6)) - 1;
			const day = parseInt(cleaned.substring(6, 8));
			const hour = cleaned.length >= 11 ? parseInt(cleaned.substring(9, 11)) : 0;
			const minute = cleaned.length >= 13 ? parseInt(cleaned.substring(11, 13)) : 0;
			const second = cleaned.length >= 15 ? parseInt(cleaned.substring(13, 15)) : 0;

			if (cleaned.endsWith("Z")) {
				return new Date(Date.UTC(year, month, day, hour, minute, second));
			}
			return new Date(year, month, day, hour, minute, second);
		}
		return null;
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

		const uid = `${Date.now()}@tasknotes-mvp`;

		const created = await this.client.createCalendarObject({
			calendar: { url: calendarHref },
			iCalString: this.generateICS({ ...eventData, uid }),
			filename: `${uid}.ics`,
		});

		console.log(`✅ Event created with UID: ${uid}\n`);

		return {
			uid,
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
			calendar: { url: calendarHref },
		});

		const eventToDelete = events.find((e: any) => {
			const data = e.data || "";
			const uid = this.extractICSField(data, "UID");
			return uid === eventUid;
		});

		if (!eventToDelete) {
			throw new Error(`Event ${eventUid} not found`);
		}

		await this.client.deleteCalendarObject({
			calendarObject: {
				url: eventToDelete.url,
				etag: eventToDelete.etag,
			},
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
			calendar: { url: calendarHref },
		});

		const eventToUpdate = events.find((e: any) => {
			const data = e.data || "";
			const uid = this.extractICSField(data, "UID");
			return uid === eventUid;
		});

		if (!eventToUpdate) {
			throw new Error(`Event ${eventUid} not found`);
		}

		// 解析现有事件数据
		const existingEvent = this.parseCalendarObject(eventToUpdate);

		// 合并更新数据
		const updatedData = {
			summary: updates.summary || existingEvent.summary,
			description: updates.description || existingEvent.description,
			start: updates.start || existingEvent.start,
			end: updates.end || existingEvent.end,
			location: updates.location || existingEvent.location,
		};

		await this.client.updateCalendarObject({
			calendarObject: {
				url: eventToUpdate.url,
				etag: eventToUpdate.etag,
				data: this.generateICS({
					...updatedData,
					uid: eventUid,
				}),
			},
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
