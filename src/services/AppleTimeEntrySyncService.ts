import { Notice, TFile } from "obsidian";
import TaskNotesPlugin from "../main";
import { AppleCalendarService } from "./AppleCalendarService";
import { TaskInfo, TimeEntry } from "../types";
import { CalendarEventData } from "./CalendarProvider";

/**
 * Service for syncing TaskNotes time entries to Apple Calendar (iCloud CalDAV).
 * Handles creating, updating, and deleting calendar events for time entries.
 */
export class AppleTimeEntrySyncService {
	private plugin: TaskNotesPlugin;
	private appleCalendarService: AppleCalendarService;

	constructor(plugin: TaskNotesPlugin, appleCalendarService: AppleCalendarService) {
		this.plugin = plugin;
		this.appleCalendarService = appleCalendarService;
	}

	/**
	 * Check if the time entry sync service is enabled and properly configured
	 */
	isEnabled(): boolean {
		const settings = this.plugin.settings.appleCalendarExport;
		const enabled = settings.enabled && settings.syncTimeEntriesEnabled;
		const hasTargetCalendar = !!settings.targetCalendarId;
		// Check if Apple Calendar is connected
		const isConnected = this.appleCalendarService.isConnected();

		return enabled && hasTargetCalendar && isConnected;
	}

	/**
	 * Apply the title template to generate the event title for a time entry
	 */
	private applyTitleTemplate(task: TaskInfo, timeEntry: TimeEntry): string {
		const template = this.plugin.settings.appleCalendarExport.timeEntryTitleTemplate;

		const untitledTask = this.plugin.i18n.translate(
			"settings.integrations.googleCalendarExport.eventDescription.untitledTask"
		);
		return template
			.replace(/\{\{taskTitle\}\}/g, task.title || untitledTask)
			.replace(/\{\{title\}\}/g, task.title || untitledTask)
			.replace(/\{\{description\}\}/g, timeEntry.description || "")
			.replace(/\{\{duration\}\}/g, timeEntry.duration ? `${timeEntry.duration}m` : "")
			.trim();
	}

	/**
	 * Build the event description for a time entry
	 */
	private buildEventDescription(task: TaskInfo, timeEntry: TimeEntry): string {
		const settings = this.plugin.settings.appleCalendarExport;
		const t = (key: string, params?: Record<string, string | number>) =>
			this.plugin.i18n.translate(
				`settings.integrations.googleCalendarExport.eventDescription.${key}` as any,
				params
			);
		const parts: string[] = [];

		// Add time entry description if available
		if (timeEntry.description) {
			parts.push(timeEntry.description);
			parts.push("");
		}

		// Add task info
		parts.push(`Task: ${task.title}`);

		// Add duration
		if (timeEntry.duration) {
			const hours = Math.floor(timeEntry.duration / 60);
			const minutes = timeEntry.duration % 60;
			const durationStr = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
			parts.push(`Duration: ${durationStr}`);
		}

		// Add Obsidian link
		if (settings.taskIncludeObsidianLink) {
			parts.push("");
			parts.push("---");
			const vaultName = this.plugin.app.vault.getName();
			const encodedPath = encodeURIComponent(task.path);
			const obsidianUri = `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodedPath}`;
			const linkText = t("openInObsidian");
			parts.push(`${linkText}: ${obsidianUri}`);
		}

		return parts.join("\n");
	}

	/**
	 * Convert a time entry to a CalDAV event payload
	 */
	private timeEntryToCalendarEvent(task: TaskInfo, timeEntry: TimeEntry): CalendarEventData | null {
		// Time entries must have both start and end times
		if (!timeEntry.startTime || !timeEntry.endTime) {
			return null;
		}

		const settings = this.plugin.settings.appleCalendarExport;

		const event: CalendarEventData = {
			summary: this.applyTitleTemplate(task, timeEntry),
			start: {
				dateTime: timeEntry.startTime,
				timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			},
			end: {
				dateTime: timeEntry.endTime,
				timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
			},
		};

		if (settings.timeEntryIncludeDescription) {
			event.description = this.buildEventDescription(task, timeEntry);
		}

		return event;
	}

	/**
	 * Sync a time entry to Apple Calendar
	 * @param task The task containing the time entry
	 * @param timeEntry The time entry to sync
	 * @param index The index of the time entry in the task's timeEntries array
	 * @returns The updated time entry with the event ID
	 */
	async syncTimeEntryToCalendar(
		task: TaskInfo,
		timeEntry: TimeEntry,
		index: number
	): Promise<TimeEntry> {
		if (!this.isEnabled()) {
			return timeEntry;
		}

		// Don't sync incomplete time entries (no end time)
		if (!timeEntry.endTime) {
			return timeEntry;
		}

		const settings = this.plugin.settings.appleCalendarExport;
		const existingEventUid = timeEntry.appleCalendarEventId;

		try {
			const eventData = this.timeEntryToCalendarEvent(task, timeEntry);
			if (!eventData) {
				console.warn(
					"[AppleTimeEntrySyncService] Could not convert time entry to event:",
					task.path,
					index
				);
				return timeEntry;
			}

			let eventUid: string;

			if (existingEventUid) {
				// Update existing event
				await this.appleCalendarService.updateEvent(
					settings.targetCalendarId,
					existingEventUid,
					eventData
				);
				eventUid = existingEventUid;
			} else {
				// Create new event
				const createdEvent = await this.appleCalendarService.createEvent(
					settings.targetCalendarId,
					eventData
				);

				// Extract the UID from the event ID format "apple-{calendarId}-{uid}"
				const eventIdMatch = createdEvent.id.match(/^apple-[^-]+-(.+)$/);
				eventUid = eventIdMatch ? eventIdMatch[1] : createdEvent.id;
			}

			// Return the updated time entry with the event ID
			const updatedTimeEntry: TimeEntry = {
				...timeEntry,
				appleCalendarEventId: eventUid,
			};

			// Save the updated time entry to the task
			await this.saveTimeEntryEventId(task.path, index, eventUid);

			return updatedTimeEntry;
		} catch (error: any) {
			// Check if it's a 404 error (event was deleted externally)
			if (error.status === 404 && existingEventUid) {
				// Clear the stale link and retry as create
				const updatedTimeEntry: TimeEntry = {
					...timeEntry,
					appleCalendarEventId: undefined,
				};
				await this.saveTimeEntryEventId(task.path, index, undefined);

				// Retry without the link
				return this.syncTimeEntryToCalendar(task, updatedTimeEntry, index);
			}

			console.error(
				"[AppleTimeEntrySyncService] Failed to sync time entry:",
				task.path,
				index,
				error
			);
			new Notice(
				this.plugin.i18n.translate(
					"settings.integrations.googleCalendarExport.notices.syncFailed",
					{ message: error.message || "Unknown error" }
				)
			);
			return timeEntry;
		}
	}

	/**
	 * Save the event ID to a specific time entry in the task's frontmatter
	 */
	private async saveTimeEntryEventId(
		taskPath: string,
		index: number,
		eventUid: string | undefined
	): Promise<void> {
		const file = this.plugin.app.vault.getAbstractFileByPath(taskPath);
		if (!(file instanceof TFile)) {
			console.warn(
				`[AppleTimeEntrySyncService] Cannot save time entry event ID: file not found at ${taskPath}`
			);
			return;
		}

		const fieldName = this.plugin.fieldMapper.toUserField("timeEntries");
		await this.plugin.app.fileManager.processFrontMatter(file, (frontmatter) => {
			const timeEntries = frontmatter[fieldName] as TimeEntry[] | undefined;
			if (timeEntries && timeEntries[index]) {
				if (eventUid) {
					timeEntries[index].appleCalendarEventId = eventUid;
				} else {
					delete timeEntries[index].appleCalendarEventId;
				}
			}
		});
	}

	/**
	 * Delete a time entry's calendar event
	 */
	async deleteTimeEntryFromCalendar(
		task: TaskInfo,
		timeEntry: TimeEntry,
		index: number
	): Promise<void> {
		if (!this.isEnabled()) {
			return;
		}

		const settings = this.plugin.settings.appleCalendarExport;
		const eventUid = timeEntry.appleCalendarEventId;

		if (!eventUid) {
			return;
		}

		try {
			await this.appleCalendarService.deleteEvent(settings.targetCalendarId, eventUid);
		} catch (error: any) {
			// 404 or 410 means event is already gone - that's fine
			if (error.status !== 404 && error.status !== 410) {
				console.error(
					"[AppleTimeEntrySyncService] Failed to delete event:",
					task.path,
					index,
					error
				);
			}
		}

		// Remove the event ID from the time entry
		await this.saveTimeEntryEventId(task.path, index, undefined);
	}

	/**
	 * Sync all time entries for a task to Apple Calendar
	 */
	async syncAllTimeEntries(task: TaskInfo): Promise<void> {
		if (!this.isEnabled() || !task.timeEntries) {
			return;
		}

		for (let i = 0; i < task.timeEntries.length; i++) {
			const timeEntry = task.timeEntries[i];
			// Only sync completed time entries (with end time)
			if (timeEntry.endTime) {
				await this.syncTimeEntryToCalendar(task, timeEntry, i);
			}
		}
	}

	/**
	 * Delete all calendar events for a task's time entries
	 */
	async deleteAllTimeEntryEvents(task: TaskInfo): Promise<void> {
		if (!task.timeEntries) {
			return;
		}

		for (let i = 0; i < task.timeEntries.length; i++) {
			const timeEntry = task.timeEntries[i];
			if (timeEntry.appleCalendarEventId) {
				await this.deleteTimeEntryFromCalendar(task, timeEntry, i);
			}
		}
	}
}
