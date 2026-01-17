/**
 * Apple Calendar Service (iCloud CalDAV)
 *
 * Provides integration with iCloud Calendar using CalDAV protocol.
 * Uses app-specific passwords for authentication.
 *
 * Note: CORS is bypassed via esbuild alias that replaces cross-fetch
 * with a shim using Obsidian's requestUrl API.
 */

import { Notice } from "obsidian";
import { createDAVClient } from "tsdav";
import type TaskNotesPlugin from "../main";
import { ICSEvent } from "../types";
import {
	CalendarProvider,
	ProviderCalendar,
	CalendarEventData,
	EventDateTime,
} from "./CalendarProvider";

// Type for the DAV client returned by createDAVClient
type DAVClientType = Awaited<ReturnType<typeof createDAVClient>>;

// Default refresh interval (15 minutes)
const REFRESH_INTERVAL_MS = 15 * 60 * 1000;

// Default time range for fetching events
const DEFAULT_PAST_DAYS = 30;
const DEFAULT_FUTURE_DAYS = 90;

// Apple blue color for calendar events
const APPLE_CALENDAR_COLOR = "#007AFF";

interface AppleCalendar {
	url: string;
	displayName: string;
	description?: string;
	calendarColor?: string;
	ctag?: string;
	components?: string[];
}

export class AppleCalendarService extends CalendarProvider {
	readonly providerId = "apple";
	readonly providerName = "Apple Calendar";

	private plugin: TaskNotesPlugin;
	private client: DAVClientType | null = null;
	private cache: Map<string, ICSEvent[]> = new Map();
	private availableCalendars: ProviderCalendar[] = [];
	private calendarColors: Map<string, string> = new Map();
	private calendarCTags: Map<string, string> = new Map();
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;
	private lastManualRefresh = 0;
	private isInitialized = false;

	constructor(plugin: TaskNotesPlugin) {
		super();
		this.plugin = plugin;
	}

	/**
	 * Initializes connection to iCloud CalDAV
	 */
	async initialize(): Promise<void> {
		const { appleUsername, applePassword, enableAppleCalendar } = this.plugin.settings;

		if (!enableAppleCalendar) {
			return;
		}

		if (!appleUsername || !applePassword) {
			console.warn("[AppleCalendar] Credentials not configured");
			return;
		}

		try {
			console.log("[AppleCalendar] Connecting to iCloud CalDAV...");

			this.client = await createDAVClient({
				serverUrl: "https://caldav.icloud.com",
				credentials: {
					username: appleUsername,
					password: applePassword,
				},
				authMethod: "Basic",
				defaultAccountType: "caldav",
			});

			this.isInitialized = true;
			console.log("[AppleCalendar] Connected successfully");

			// Fetch calendars and events
			await this.refreshAllCalendars();

			// Start auto-refresh timer
			this.startRefreshTimer();
		} catch (error) {
			console.error("[AppleCalendar] Failed to connect:", error);
			this.isInitialized = false;

			if ((error as Error).message?.includes("401")) {
				new Notice(
					this.plugin.i18n.translate("notices.appleCalendar.authFailed") ||
						"Apple Calendar authentication failed. Please check your credentials."
				);
			} else {
				new Notice(
					this.plugin.i18n.translate("notices.appleCalendar.connectionFailed") ||
						"Failed to connect to Apple Calendar."
				);
			}
			throw error;
		}
	}

	/**
	 * Lists all available calendars from iCloud
	 */
	async listCalendars(): Promise<ProviderCalendar[]> {
		if (!this.client) {
			return [];
		}

		try {
			const calendars = await this.client.fetchCalendars();

			// Filter calendars that support VEVENT (exclude reminder-only calendars)
			const eventCalendars = calendars.filter(
				(cal: AppleCalendar) => cal.components?.includes("VEVENT")
			);

			this.availableCalendars = eventCalendars.map((cal: AppleCalendar) => {
				const color = cal.calendarColor || APPLE_CALENDAR_COLOR;
				this.calendarColors.set(cal.url, color);

				return {
					id: cal.url,
					summary: cal.displayName || "Untitled",
					description: cal.description,
					backgroundColor: color,
					primary: false,
				};
			});

			return this.availableCalendars;
		} catch (error) {
			console.error("[AppleCalendar] Failed to list calendars:", error);
			return [];
		}
	}

	/**
	 * Gets all cached calendar events
	 */
	getAllEvents(): ICSEvent[] {
		const allEvents: ICSEvent[] = [];
		for (const events of this.cache.values()) {
			allEvents.push(...events);
		}
		console.log(`[AppleCalendar] getAllEvents() called, returning ${allEvents.length} events, cache size: ${this.cache.size}`);
		return allEvents;
	}

	/**
	 * Gets available calendars
	 */
	getAvailableCalendars(): ProviderCalendar[] {
		return this.availableCalendars;
	}

	/**
	 * Refreshes all enabled calendars
	 */
	async refresh(): Promise<void> {
		if (!this.client || !this.isInitialized) {
			return;
		}

		await this.refreshAllCalendars();
	}

	/**
	 * Refreshes all enabled calendars with CTag-based incremental sync
	 */
	private async refreshAllCalendars(): Promise<void> {
		if (!this.client) return;

		try {
			// First, fetch calendar list
			await this.listCalendars();
			console.log("[AppleCalendar] Available calendars:", this.availableCalendars.map(c => ({ id: c.id, name: c.summary })));

			const enabledCalendarIds = this.getEnabledCalendarIds();
			console.log("[AppleCalendar] Enabled calendar IDs:", enabledCalendarIds);

			for (const calendar of this.availableCalendars) {
				if (!enabledCalendarIds.includes(calendar.id)) {
					console.log(`[AppleCalendar] Skipping disabled calendar: ${calendar.summary}`);
					continue;
				}

				console.log(`[AppleCalendar] Fetching events from: ${calendar.summary}`);
				await this.fetchCalendarEvents(calendar.id);
			}

			const totalEvents = this.getAllEvents().length;
			console.log(`[AppleCalendar] Total events in cache: ${totalEvents}`);
			this.emit("data-changed");
		} catch (error) {
			console.error("[AppleCalendar] Failed to refresh calendars:", error);
		}
	}

	/**
	 * Fetches events from a specific calendar
	 */
	private async fetchCalendarEvents(calendarUrl: string): Promise<void> {
		if (!this.client) return;

		try {
			const now = new Date();
			const startTime = new Date(now);
			startTime.setDate(now.getDate() - DEFAULT_PAST_DAYS);

			const endTime = new Date(now);
			endTime.setDate(now.getDate() + DEFAULT_FUTURE_DAYS);

			console.log(`[AppleCalendar] Fetching events from ${startTime.toISOString()} to ${endTime.toISOString()}`);

			const calendarObjects = await this.client.fetchCalendarObjects({
				calendar: { url: calendarUrl },
				timeRange: {
					start: startTime.toISOString(),
					end: endTime.toISOString(),
				},
			});

			console.log(`[AppleCalendar] Received ${calendarObjects.length} calendar objects from server`);

			const events: ICSEvent[] = [];

			for (const calObject of calendarObjects) {
				const event = this.parseCalendarObject(calObject, calendarUrl);
				if (event) {
					console.log(`[AppleCalendar] Parsed event: "${event.title}" on ${event.start}`);
					events.push(event);
				} else {
					console.log(`[AppleCalendar] Failed to parse calendar object:`, calObject.data?.substring(0, 200));
				}
			}

			console.log(`[AppleCalendar] Successfully parsed ${events.length} events`);
			this.cache.set(calendarUrl, events);
		} catch (error) {
			console.error(`[AppleCalendar] Failed to fetch events from ${calendarUrl}:`, error);
		}
	}

	/**
	 * Parses a CalDAV calendar object into ICSEvent format
	 */
	private parseCalendarObject(
		calObject: { data?: string; url?: string; etag?: string },
		calendarUrl: string
	): ICSEvent | null {
		const data = calObject.data || "";
		if (!data) return null;

		const uid = this.extractICSField(data, "UID");
		if (!uid) return null;

		const summary = this.extractICSField(data, "SUMMARY") || "No title";
		const description = this.extractICSField(data, "DESCRIPTION");
		const location = this.extractICSField(data, "LOCATION");
		const dtstart = this.extractICSField(data, "DTSTART");
		const dtend = this.extractICSField(data, "DTEND");

		// Determine if all-day event
		const allDay = dtstart ? !dtstart.includes("T") : false;

		// Parse dates
		const startDate = this.parseICSDate(dtstart);
		const endDate = this.parseICSDate(dtend);

		if (!startDate) return null;

		// Get calendar color
		const color = this.calendarColors.get(calendarUrl) || APPLE_CALENDAR_COLOR;

		// Generate unique ID for TaskNotes
		const calendarId = this.extractCalendarId(calendarUrl);

		return {
			id: `apple-${calendarId}-${uid}`,
			subscriptionId: `apple-${calendarId}`,
			title: summary,
			description,
			start: startDate.toISOString(),
			end: endDate?.toISOString(),
			allDay,
			location,
			color,
		};
	}

	/**
	 * Extracts a field value from ICS data
	 */
	private extractICSField(icsData: string, fieldName: string): string | undefined {
		// Handle multi-line fields (lines starting with space or tab are continuations)
		const normalizedData = icsData.replace(/\r\n[ \t]/g, "");

		const regex = new RegExp(`^${fieldName}(?:;[^:]*)?:(.*)$`, "m");
		const match = normalizedData.match(regex);
		return match ? this.unescapeICSValue(match[1].trim()) : undefined;
	}

	/**
	 * Unescapes ICS field values
	 */
	private unescapeICSValue(value: string): string {
		return value
			.replace(/\\n/g, "\n")
			.replace(/\\,/g, ",")
			.replace(/\\;/g, ";")
			.replace(/\\\\/g, "\\");
	}

	/**
	 * Parses ICS date format to JavaScript Date
	 */
	private parseICSDate(dateStr: string | undefined): Date | null {
		if (!dateStr) return null;

		// Remove any parameters (e.g., TZID)
		const cleanDate = dateStr.replace(/^[^:]*:/, "");

		// Handle format: 20250116T120000Z or 20250116
		const cleaned = cleanDate.replace(/[^0-9TZ]/g, "");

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
	 * Extracts a short calendar ID from the full URL
	 */
	private extractCalendarId(url: string): string {
		// Extract the UUID part from the URL
		const match = url.match(/calendars\/([^/]+)\/?$/);
		return match ? match[1] : url;
	}

	/**
	 * Creates a new calendar event
	 */
	async createEvent(calendarId: string, event: CalendarEventData): Promise<ICSEvent> {
		if (!this.client) {
			throw new Error("Apple Calendar client not initialized");
		}

		const uid = `${Date.now()}@tasknotes`;
		const icsString = this.generateICS(uid, event);

		try {
			await this.client.createCalendarObject({
				calendar: { url: calendarId },
				iCalString: icsString,
				filename: `${uid}.ics`,
			});

			// Refresh to get the created event
			await this.fetchCalendarEvents(calendarId);
			this.emit("data-changed");

			// Return the created event
			const shortCalendarId = this.extractCalendarId(calendarId);
			const allDay = !event.start.dateTime;

			return {
				id: `apple-${shortCalendarId}-${uid}`,
				subscriptionId: `apple-${shortCalendarId}`,
				title: event.summary,
				description: event.description,
				start: event.start.dateTime || event.start.date || new Date().toISOString(),
				end: event.end.dateTime || event.end.date,
				allDay,
				location: event.location,
				color: this.calendarColors.get(calendarId) || APPLE_CALENDAR_COLOR,
			};
		} catch (error) {
			console.error("[AppleCalendar] Failed to create event:", error);
			throw error;
		}
	}

	/**
	 * Updates an existing calendar event
	 */
	async updateEvent(
		calendarId: string,
		eventId: string,
		updates: Partial<CalendarEventData>
	): Promise<ICSEvent> {
		if (!this.client) {
			throw new Error("Apple Calendar client not initialized");
		}

		try {
			// Find the event in the calendar
			const calendarObjects = await this.client.fetchCalendarObjects({
				calendar: { url: calendarId },
			});

			const eventObject = calendarObjects.find((obj: { data?: string }) => {
				const data = obj.data || "";
				const uid = this.extractICSField(data, "UID");
				return uid === eventId;
			});

			if (!eventObject) {
				throw new Error(`Event ${eventId} not found`);
			}

			// Parse existing event data
			const existingEvent = this.parseCalendarObject(eventObject, calendarId);
			if (!existingEvent) {
				throw new Error(`Could not parse event ${eventId}`);
			}

			// Merge updates
			const updatedEvent: CalendarEventData = {
				summary: updates.summary || existingEvent.title,
				description: updates.description ?? existingEvent.description,
				start: updates.start || this.dateToEventDateTime(existingEvent.start, existingEvent.allDay),
				end: updates.end || this.dateToEventDateTime(existingEvent.end, existingEvent.allDay),
				location: updates.location ?? existingEvent.location,
			};

			// Generate updated ICS
			const icsString = this.generateICS(eventId, updatedEvent);

			// Update on server
			await this.client.updateCalendarObject({
				calendarObject: {
					url: (eventObject as { url: string }).url,
					etag: (eventObject as { etag?: string }).etag,
					data: icsString,
				},
			});

			// Refresh cache
			await this.fetchCalendarEvents(calendarId);
			this.emit("data-changed");

			// Return updated event
			const shortCalendarId = this.extractCalendarId(calendarId);
			const allDay = !updatedEvent.start.dateTime;

			return {
				id: `apple-${shortCalendarId}-${eventId}`,
				subscriptionId: `apple-${shortCalendarId}`,
				title: updatedEvent.summary,
				description: updatedEvent.description,
				start: updatedEvent.start.dateTime || updatedEvent.start.date || "",
				end: updatedEvent.end.dateTime || updatedEvent.end.date,
				allDay,
				location: updatedEvent.location,
				color: this.calendarColors.get(calendarId) || APPLE_CALENDAR_COLOR,
			};
		} catch (error) {
			console.error("[AppleCalendar] Failed to update event:", error);
			throw error;
		}
	}

	/**
	 * Deletes a calendar event
	 */
	async deleteEvent(calendarId: string, eventId: string): Promise<void> {
		if (!this.client) {
			throw new Error("Apple Calendar client not initialized");
		}

		try {
			// Find the event in the calendar
			const calendarObjects = await this.client.fetchCalendarObjects({
				calendar: { url: calendarId },
			});

			const eventObject = calendarObjects.find((obj: { data?: string }) => {
				const data = obj.data || "";
				const uid = this.extractICSField(data, "UID");
				return uid === eventId;
			});

			if (!eventObject) {
				throw new Error(`Event ${eventId} not found`);
			}

			// Delete from server
			await this.client.deleteCalendarObject({
				calendarObject: {
					url: (eventObject as { url: string }).url,
					etag: (eventObject as { etag?: string }).etag,
				},
			});

			// Refresh cache
			await this.fetchCalendarEvents(calendarId);
			this.emit("data-changed");
		} catch (error) {
			console.error("[AppleCalendar] Failed to delete event:", error);
			throw error;
		}
	}

	/**
	 * Creates a new calendar (not supported by iCloud CalDAV)
	 */
	async createCalendar(_summary: string, _description?: string): Promise<string> {
		throw new Error("Creating calendars is not supported for Apple Calendar");
	}

	/**
	 * Generates iCalendar string for an event
	 */
	private generateICS(uid: string, event: CalendarEventData): string {
		const formatDate = (dt: EventDateTime): string => {
			if (dt.date) {
				// All-day event: YYYYMMDD
				return dt.date.replace(/-/g, "");
			}
			if (dt.dateTime) {
				// Timed event: YYYYMMDDTHHMMSSZ
				const date = new Date(dt.dateTime);
				return date.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
			}
			return "";
		};

		const escapeValue = (value: string | undefined): string => {
			if (!value) return "";
			return value
				.replace(/\\/g, "\\\\")
				.replace(/;/g, "\\;")
				.replace(/,/g, "\\,")
				.replace(/\n/g, "\\n");
		};

		const lines = [
			"BEGIN:VCALENDAR",
			"VERSION:2.0",
			"PRODID:-//TaskNotes//CalDAV//EN",
			"CALSCALE:GREGORIAN",
			"METHOD:PUBLISH",
			"BEGIN:VEVENT",
			`UID:${uid}`,
			`DTSTAMP:${formatDate({ dateTime: new Date().toISOString() })}`,
			`DTSTART:${formatDate(event.start)}`,
			`DTEND:${formatDate(event.end)}`,
			`SUMMARY:${escapeValue(event.summary)}`,
		];

		if (event.description) {
			lines.push(`DESCRIPTION:${escapeValue(event.description)}`);
		}
		if (event.location) {
			lines.push(`LOCATION:${escapeValue(event.location)}`);
		}

		lines.push("STATUS:CONFIRMED", "END:VEVENT", "END:VCALENDAR");

		return lines.join("\r\n");
	}

	/**
	 * Converts an ISO date string to EventDateTime
	 */
	private dateToEventDateTime(dateStr: string | undefined, allDay: boolean): EventDateTime {
		if (!dateStr) {
			return { dateTime: new Date().toISOString() };
		}

		if (allDay) {
			// Return date only (YYYY-MM-DD)
			return { date: dateStr.split("T")[0] };
		}

		return { dateTime: dateStr };
	}

	/**
	 * Gets enabled calendar IDs from settings
	 */
	private getEnabledCalendarIds(): string[] {
		const enabled = this.plugin.settings.enabledAppleCalendars;
		// If no calendars explicitly enabled, show all
		if (!enabled || enabled.length === 0) {
			return this.availableCalendars.map((cal) => cal.id);
		}
		return enabled;
	}

	/**
	 * Starts the auto-refresh timer
	 */
	private startRefreshTimer(): void {
		if (this.refreshTimer) {
			clearInterval(this.refreshTimer);
		}

		this.refreshTimer = setInterval(async () => {
			try {
				await this.refreshAllCalendars();
			} catch (error) {
				console.error("[AppleCalendar] Auto-refresh failed:", error);
			}
		}, REFRESH_INTERVAL_MS);
	}

	/**
	 * Clears all cached data
	 */
	clearCache(): void {
		this.cache.clear();
		this.calendarCTags.clear();
	}

	/**
	 * Cleanup when service is destroyed
	 */
	destroy(): void {
		if (this.refreshTimer) {
			clearInterval(this.refreshTimer);
			this.refreshTimer = null;
		}
		this.cache.clear();
		this.client = null;
		this.isInitialized = false;
	}

	/**
	 * Check if service is connected
	 */
	isConnected(): boolean {
		return this.isInitialized && this.client !== null;
	}

	/**
	 * Manual refresh with rate limiting
	 */
	async manualRefresh(): Promise<void> {
		const now = Date.now();
		const minInterval = 5000; // 5 seconds minimum between manual refreshes

		if (now - this.lastManualRefresh < minInterval) {
			return;
		}

		this.lastManualRefresh = now;
		await this.refresh();
	}
}
