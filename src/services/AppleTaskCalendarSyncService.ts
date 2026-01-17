import { Notice, TFile } from "obsidian";
import { format } from "date-fns";
import TaskNotesPlugin from "../main";
import { AppleCalendarService } from "./AppleCalendarService";
import { TaskInfo } from "../types";
import { CalendarEventData, EventDateTime } from "./CalendarProvider";

/** Debounce delay for rapid task updates (ms) */
const SYNC_DEBOUNCE_MS = 500;

/** Max concurrent API calls during bulk sync to avoid rate limits */
const SYNC_CONCURRENCY_LIMIT = 5;

/**
 * Service for syncing TaskNotes tasks to Apple Calendar (iCloud CalDAV).
 * Handles creating, updating, and deleting calendar events when tasks change.
 */
export class AppleTaskCalendarSyncService {
	private plugin: TaskNotesPlugin;
	private appleCalendarService: AppleCalendarService;

	/** Debounce timers for pending syncs, keyed by task path */
	private pendingSyncs: Map<string, ReturnType<typeof setTimeout>> = new Map();

	/** In-flight sync operations to prevent concurrent syncs for the same task */
	private inFlightSyncs: Map<string, Promise<void>> = new Map();

	constructor(plugin: TaskNotesPlugin, appleCalendarService: AppleCalendarService) {
		this.plugin = plugin;
		this.appleCalendarService = appleCalendarService;
	}

	/**
	 * Clean up pending timers (call on plugin unload)
	 */
	destroy(): void {
		for (const timer of this.pendingSyncs.values()) {
			clearTimeout(timer);
		}
		this.pendingSyncs.clear();
	}

	/**
	 * Process items in parallel with a concurrency limit.
	 * Executes up to SYNC_CONCURRENCY_LIMIT operations simultaneously.
	 */
	private async processInParallel<T>(
		items: T[],
		processor: (item: T) => Promise<void>
	): Promise<void> {
		const executing: Promise<void>[] = [];

		for (const item of items) {
			const promise = processor(item).then(() => {
				executing.splice(executing.indexOf(promise), 1);
			});
			executing.push(promise);

			if (executing.length >= SYNC_CONCURRENCY_LIMIT) {
				await Promise.race(executing);
			}
		}

		await Promise.all(executing);
	}

	/**
	 * Check if the sync service is enabled and properly configured
	 */
	isEnabled(): boolean {
		const settings = this.plugin.settings.appleCalendarExport;
		const enabled = settings.enabled && settings.syncTasksEnabled;
		const hasTargetCalendar = !!settings.targetCalendarId;
		// Check if Apple Calendar is connected
		const isConnected = this.appleCalendarService.isConnected();

		console.log("[AppleTaskCalendarSync] isEnabled check:", {
			settingsEnabled: settings.enabled,
			syncTasksEnabled: settings.syncTasksEnabled,
			hasTargetCalendar,
			targetCalendarId: settings.targetCalendarId,
			isConnected,
			result: enabled && hasTargetCalendar && isConnected,
		});

		return enabled && hasTargetCalendar && isConnected;
	}

	/**
	 * Determine if a task should be synced based on settings and task properties
	 */
	shouldSyncTask(task: TaskInfo): boolean {
		if (!this.isEnabled()) return false;

		const settings = this.plugin.settings.appleCalendarExport;

		// Don't sync archived tasks
		if (task.archived) return false;

		// Check if task has the required date(s) based on sync trigger setting
		switch (settings.taskSyncTrigger) {
			case "scheduled":
				return !!task.scheduled;
			case "due":
				return !!task.due;
			case "both":
				return !!task.scheduled || !!task.due;
			default:
				return false;
		}
	}

	/**
	 * Get the Apple Calendar event UID from the task's frontmatter.
	 * First tries the task object's cached value, then falls back to reading directly from file.
	 */
	getTaskEventId(task: TaskInfo): string | undefined {
		return task.appleCalendarEventId;
	}

	/**
	 * Get the Apple Calendar event UID directly from the file's frontmatter.
	 * This is more reliable than using cached task data when the frontmatter was recently updated.
	 */
	private async getTaskEventIdFromFile(taskPath: string): Promise<string | undefined> {
		const file = this.plugin.app.vault.getAbstractFileByPath(taskPath);
		if (!(file instanceof TFile)) {
			return undefined;
		}

		const fieldName = this.plugin.fieldMapper.toUserField("appleCalendarEventId");
		const cache = this.plugin.app.metadataCache.getFileCache(file);
		return cache?.frontmatter?.[fieldName];
	}

	/**
	 * Save the Apple Calendar event UID to the task's frontmatter
	 */
	private async saveTaskEventId(taskPath: string, eventUid: string): Promise<void> {
		const file = this.plugin.app.vault.getAbstractFileByPath(taskPath);
		if (!(file instanceof TFile)) {
			console.warn(`[AppleTaskCalendarSync] Cannot save event ID: file not found at ${taskPath}`);
			return;
		}

		const fieldName = this.plugin.fieldMapper.toUserField("appleCalendarEventId");
		await this.plugin.app.fileManager.processFrontMatter(file, (frontmatter) => {
			frontmatter[fieldName] = eventUid;
		});
	}

	/**
	 * Remove the Apple Calendar event UID from the task's frontmatter
	 */
	private async removeTaskEventId(taskPath: string): Promise<void> {
		const file = this.plugin.app.vault.getAbstractFileByPath(taskPath);
		if (!(file instanceof TFile)) {
			console.warn(
				`[AppleTaskCalendarSync] Cannot remove event ID: file not found at ${taskPath}`
			);
			return;
		}

		const fieldName = this.plugin.fieldMapper.toUserField("appleCalendarEventId");
		await this.plugin.app.fileManager.processFrontMatter(file, (frontmatter) => {
			delete frontmatter[fieldName];
		});
	}

	/**
	 * Apply the title template to generate the event title
	 */
	private applyTitleTemplate(task: TaskInfo): string {
		const template = this.plugin.settings.appleCalendarExport.taskEventTitleTemplate;

		// Get human-readable labels for status and priority
		const statusConfig = task.status
			? this.plugin.statusManager.getStatusConfig(task.status)
			: null;
		const priorityConfig = task.priority
			? this.plugin.priorityManager.getPriorityConfig(task.priority)
			: null;

		const untitledTask = this.plugin.i18n.translate(
			"settings.integrations.googleCalendarExport.eventDescription.untitledTask"
		);
		return template
			.replace(/\{\{title\}\}/g, task.title || untitledTask)
			.replace(/\{\{status\}\}/g, statusConfig?.label || task.status || "")
			.replace(/\{\{priority\}\}/g, priorityConfig?.label || task.priority || "")
			.replace(/\{\{due\}\}/g, task.due || "")
			.replace(/\{\{scheduled\}\}/g, task.scheduled || "")
			.trim();
	}

	/**
	 * Build the event description from task properties
	 */
	private buildEventDescription(task: TaskInfo): string {
		const settings = this.plugin.settings.appleCalendarExport;
		const t = (key: string, params?: Record<string, string | number>) =>
			this.plugin.i18n.translate(
				`settings.integrations.googleCalendarExport.eventDescription.${key}` as any,
				params
			);
		const parts: string[] = [];

		// Add task metadata
		if (task.priority && task.priority !== "none") {
			const priorityConfig = this.plugin.priorityManager.getPriorityConfig(task.priority);
			parts.push(t("priority", { value: priorityConfig?.label || task.priority }));
		}

		if (task.status) {
			const statusConfig = this.plugin.statusManager.getStatusConfig(task.status);
			parts.push(t("status", { value: statusConfig?.label || task.status }));
		}

		// Add dates
		if (task.due) {
			parts.push(t("due", { value: task.due }));
		}
		if (task.scheduled) {
			parts.push(t("scheduled", { value: task.scheduled }));
		}

		// Add time estimate
		if (task.timeEstimate) {
			const hours = Math.floor(task.timeEstimate / 60);
			const minutes = task.timeEstimate % 60;
			const estimateStr = hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
			parts.push(t("timeEstimate", { value: estimateStr }));
		}

		// Add tags
		if (task.tags && task.tags.length > 0) {
			parts.push(t("tags", { value: task.tags.map((tag) => `#${tag}`).join(", ") }));
		}

		// Add contexts
		if (task.contexts && task.contexts.length > 0) {
			parts.push(t("contexts", { value: task.contexts.map((c) => `@${c}`).join(", ") }));
		}

		// Add projects
		if (task.projects && task.projects.length > 0) {
			parts.push(t("projects", { value: task.projects.join(", ") }));
		}

		// Add separator before link
		if (parts.length > 0 && settings.taskIncludeObsidianLink) {
			parts.push("");
			parts.push("---");
		}

		// Add Obsidian link
		if (settings.taskIncludeObsidianLink) {
			const vaultName = this.plugin.app.vault.getName();
			const encodedPath = encodeURIComponent(task.path);
			const obsidianUri = `obsidian://open?vault=${encodeURIComponent(vaultName)}&file=${encodedPath}`;
			const linkText = t("openInObsidian");
			parts.push(`${linkText}: ${obsidianUri}`);
		}

		return parts.join("\n");
	}

	/**
	 * Get the date to use for the calendar event based on settings
	 */
	private getEventDate(task: TaskInfo): string | undefined {
		const settings = this.plugin.settings.appleCalendarExport;

		switch (settings.taskSyncTrigger) {
			case "scheduled":
				return task.scheduled;
			case "due":
				return task.due;
			case "both":
				// Prefer scheduled, fall back to due
				return task.scheduled || task.due;
			default:
				return undefined;
		}
	}

	/**
	 * Parse a task date string and determine if it's all-day or timed
	 */
	private parseDateForEvent(dateStr: string): {
		date?: string;
		dateTime?: string;
		timeZone?: string;
		isAllDay: boolean;
	} {
		// Check if the date includes a time component (has 'T')
		if (dateStr.includes("T")) {
			// Timed event - parse and format for CalDAV
			const date = new Date(dateStr);
			return {
				dateTime: date.toISOString(),
				timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
				isAllDay: false,
			};
		} else {
			// All-day event - just use the date string
			return {
				date: dateStr,
				isAllDay: true,
			};
		}
	}

	/**
	 * Calculate the end date/time for an event
	 */
	private getEventEnd(
		startInfo: { date?: string; dateTime?: string; timeZone?: string; isAllDay: boolean },
		task: TaskInfo
	): EventDateTime {
		const settings = this.plugin.settings.appleCalendarExport;

		if (startInfo.isAllDay || settings.taskCreateAsAllDay) {
			// All-day events: end is the same date (CalDAV uses exclusive end date)
			if (startInfo.date) {
				const startDate = new Date(startInfo.date + "T00:00:00");
				const endDate = new Date(startDate);
				endDate.setDate(endDate.getDate() + 1);
				return { date: format(endDate, "yyyy-MM-dd") };
			}
			// Fallback for dateTime that should be all-day
			const startDate = new Date(startInfo.dateTime!);
			const endDate = new Date(startDate);
			endDate.setDate(endDate.getDate() + 1);
			return { date: format(endDate, "yyyy-MM-dd") };
		} else {
			// Timed events: use duration
			const duration = task.timeEstimate || settings.taskDefaultEventDuration;
			const startDate = new Date(startInfo.dateTime!);
			const endDate = new Date(startDate.getTime() + duration * 60 * 1000);
			return {
				dateTime: endDate.toISOString(),
				timeZone: startInfo.timeZone,
			};
		}
	}

	/**
	 * Convert a task to a CalDAV event payload
	 */
	private taskToCalendarEvent(task: TaskInfo): CalendarEventData | null {
		const eventDate = this.getEventDate(task);
		if (!eventDate) return null;

		const settings = this.plugin.settings.appleCalendarExport;
		const startInfo = this.parseDateForEvent(eventDate);

		// Determine start
		let start: EventDateTime;
		if (settings.taskCreateAsAllDay && !startInfo.isAllDay) {
			// Convert to all-day - use local date
			const localDate = new Date(eventDate);
			const dateOnly = format(localDate, "yyyy-MM-dd");
			start = { date: dateOnly };
		} else if (startInfo.isAllDay) {
			start = { date: startInfo.date };
		} else {
			start = { dateTime: startInfo.dateTime, timeZone: startInfo.timeZone };
		}

		// Calculate end based on start and duration
		const adjustedStartInfo = {
			...startInfo,
			isAllDay: settings.taskCreateAsAllDay || startInfo.isAllDay,
			date: start.date,
			dateTime: start.dateTime,
		};
		const end = this.getEventEnd(adjustedStartInfo, task);

		const event: CalendarEventData = {
			summary: this.applyTitleTemplate(task),
			start,
			end,
		};

		if (settings.taskIncludeDescription) {
			event.description = this.buildEventDescription(task);
		}

		return event;
	}

	/**
	 * Sync a task to Apple Calendar (create or update)
	 */
	async syncTaskToCalendar(task: TaskInfo): Promise<void> {
		if (!this.shouldSyncTask(task)) {
			return;
		}

		const settings = this.plugin.settings.appleCalendarExport;
		// Try cached value first, then fall back to reading directly from file
		// This handles cases where frontmatter was just updated but cache hasn't synced yet
		let existingEventUid = this.getTaskEventId(task);
		if (!existingEventUid) {
			existingEventUid = await this.getTaskEventIdFromFile(task.path);
		}

		try {
			const eventData = this.taskToCalendarEvent(task);
			if (!eventData) {
				console.warn(
					"[AppleTaskCalendarSync] Could not convert task to event:",
					task.path
				);
				return;
			}

			if (existingEventUid) {
				// Update existing event
				await this.appleCalendarService.updateEvent(
					settings.targetCalendarId,
					existingEventUid,
					eventData
				);
			} else {
				// Create new event
				const createdEvent = await this.appleCalendarService.createEvent(
					settings.targetCalendarId,
					eventData
				);

				// Extract the UID from the event ID
				// UID format is "{timestamp}@tasknotes", event ID format is "apple-{calendarId}-{uid}"
				// Since calendarId may contain dashes, we match the UID pattern directly
				const eventIdMatch = createdEvent.id.match(/(\d+@tasknotes)$/);
				const eventUid = eventIdMatch ? eventIdMatch[1] : createdEvent.id;

				// Save the event UID to the task's frontmatter
				await this.saveTaskEventId(task.path, eventUid);
			}
		} catch (error: any) {
			// Check if event was not found (deleted externally or stale link)
			const isNotFoundError =
				error.status === 404 ||
				error.message?.includes("not found") ||
				error.message?.includes("Not Found");

			if (isNotFoundError && existingEventUid) {
				console.log(
					"[AppleTaskCalendarSync] Event not found, clearing stale link and recreating:",
					task.path
				);
				// Clear the stale link and retry as create
				await this.removeTaskEventId(task.path);
				// Retry without the link - refetch task to get updated version
				const updatedTask = await this.plugin.cacheManager.getTaskInfo(task.path);
				if (updatedTask) {
					return this.syncTaskToCalendar(updatedTask);
				}
			}

			console.error("[AppleTaskCalendarSync] Failed to sync task:", task.path, error);
			new Notice(
				this.plugin.i18n.translate(
					"settings.integrations.googleCalendarExport.notices.syncFailed",
					{ message: error.message || "Unknown error" }
				)
			);
		}
	}

	/**
	 * Update a task in Apple Calendar when it changes.
	 * Debounced to prevent rapid-fire API calls during quick successive edits.
	 */
	async updateTaskInCalendar(task: TaskInfo): Promise<void> {
		if (!this.plugin.settings.appleCalendarExport.syncOnTaskUpdate) {
			return;
		}

		const taskPath = task.path;

		// Cancel any pending debounced sync for this task
		const existingTimer = this.pendingSyncs.get(taskPath);
		if (existingTimer) {
			clearTimeout(existingTimer);
		}

		// Return a promise that resolves when the debounced sync completes
		return new Promise((resolve, reject) => {
			const timer = setTimeout(async () => {
				this.pendingSyncs.delete(taskPath);

				// Wait for any in-flight sync to complete before starting a new one
				const inFlight = this.inFlightSyncs.get(taskPath);
				if (inFlight) {
					await inFlight.catch(() => {}); // Ignore errors from previous sync
				}

				// Re-fetch the task to get the latest state after debounce
				const freshTask = await this.plugin.cacheManager.getTaskInfo(taskPath);
				if (!freshTask) {
					resolve();
					return;
				}

				const syncPromise = this.executeTaskUpdate(freshTask);
				this.inFlightSyncs.set(taskPath, syncPromise);

				try {
					await syncPromise;
					resolve();
				} catch (error) {
					reject(error);
				} finally {
					this.inFlightSyncs.delete(taskPath);
				}
			}, SYNC_DEBOUNCE_MS);

			this.pendingSyncs.set(taskPath, timer);
		});
	}

	/**
	 * Internal method that performs the actual task update sync
	 */
	private async executeTaskUpdate(task: TaskInfo): Promise<void> {
		const existingEventUid = this.getTaskEventId(task);

		// If task no longer meets sync criteria, delete the event
		if (!this.shouldSyncTask(task)) {
			if (existingEventUid) {
				await this.deleteTaskFromCalendar(task);
			}
			return;
		}

		// Sync the updated task
		await this.syncTaskToCalendar(task);
	}

	/**
	 * Handle task completion - update the calendar event.
	 * Adds a checkmark to the event title.
	 */
	async completeTaskInCalendar(task: TaskInfo): Promise<void> {
		if (!this.plugin.settings.appleCalendarExport.syncOnTaskComplete) {
			return;
		}

		const settings = this.plugin.settings.appleCalendarExport;
		const existingEventUid = this.getTaskEventId(task);
		if (!existingEventUid) {
			return;
		}

		try {
			// Update the event title to indicate completion
			const completedTitle = `✓ ${this.applyTitleTemplate(task)}`;
			const description = settings.taskIncludeDescription
				? this.buildEventDescription(task)
				: undefined;

			await this.appleCalendarService.updateEvent(settings.targetCalendarId, existingEventUid, {
				summary: completedTitle,
				description,
				// Preserve the original start/end times
				start: { date: task.scheduled || task.due },
				end: { date: task.scheduled || task.due },
			});
		} catch (error: any) {
			if (error.status === 404) {
				// Event was deleted externally, clean up the link
				await this.removeTaskEventId(task.path);
				return;
			}
			console.error(
				"[AppleTaskCalendarSync] Failed to update completed task:",
				task.path,
				error
			);
		}
	}

	/**
	 * Delete a task's calendar event
	 */
	async deleteTaskFromCalendar(task: TaskInfo): Promise<void> {
		if (!this.plugin.settings.appleCalendarExport.syncOnTaskDelete) {
			return;
		}

		const settings = this.plugin.settings.appleCalendarExport;
		const existingEventUid = this.getTaskEventId(task);
		if (!existingEventUid) {
			return;
		}

		try {
			await this.appleCalendarService.deleteEvent(settings.targetCalendarId, existingEventUid);
		} catch (error: any) {
			// 404 or 410 means event is already gone - that's fine
			if (error.status !== 404 && error.status !== 410) {
				console.error("[AppleTaskCalendarSync] Failed to delete event:", task.path, error);
			}
		}

		// Always remove the event ID from frontmatter
		await this.removeTaskEventId(task.path);
	}

	/**
	 * Delete a task's calendar event by path (used when task is being deleted)
	 */
	async deleteTaskFromCalendarByPath(taskPath: string, eventUid: string): Promise<void> {
		if (!this.plugin.settings.appleCalendarExport.syncOnTaskDelete) {
			return;
		}

		const settings = this.plugin.settings.appleCalendarExport;

		try {
			await this.appleCalendarService.deleteEvent(settings.targetCalendarId, eventUid);
		} catch (error: any) {
			// 404 or 410 means event is already gone - that's fine
			if (error.status !== 404 && error.status !== 410) {
				console.error("[AppleTaskCalendarSync] Failed to delete event:", taskPath, error);
			}
		}
		// No need to remove from frontmatter since the task file is being deleted
	}

	/**
	 * Sync all tasks to Apple Calendar (initial sync or resync).
	 * Uses parallel execution with concurrency limits to improve performance.
	 */
	async syncAllTasks(): Promise<{ synced: number; failed: number; skipped: number }> {
		const results = { synced: 0, failed: 0, skipped: 0 };

		if (!this.isEnabled()) {
			new Notice(
				this.plugin.i18n.translate(
					"settings.integrations.googleCalendarExport.notices.notEnabledOrConfigured"
				)
			);
			return results;
		}

		const allTasks = await this.plugin.cacheManager.getAllTasks();

		// Filter to only tasks that should be synced
		const tasksToSync = allTasks.filter((task) => {
			if (!this.shouldSyncTask(task)) {
				results.skipped++;
				return false;
			}
			return true;
		});

		const total = allTasks.length;
		new Notice(
			this.plugin.i18n.translate(
				"settings.integrations.googleCalendarExport.notices.syncingTasks",
				{ total }
			)
		);

		// Process tasks in parallel with concurrency limit
		await this.processInParallel(tasksToSync, async (task) => {
			try {
				await this.syncTaskToCalendar(task);
				results.synced++;
			} catch (error) {
				results.failed++;
				console.error(`[AppleTaskCalendarSync] Failed to sync task ${task.path}:`, error);
			}
		});

		new Notice(
			this.plugin.i18n.translate(
				"settings.integrations.googleCalendarExport.notices.syncComplete",
				{
					synced: results.synced,
					failed: results.failed,
					skipped: results.skipped,
				}
			)
		);

		return results;
	}

	/**
	 * Remove all task-event links and optionally delete events.
	 * Iterates over all tasks and removes the appleCalendarEventId from frontmatter.
	 */
	async unlinkAllTasks(deleteEvents: boolean = false): Promise<void> {
		const settings = this.plugin.settings.appleCalendarExport;
		const tasks = await this.plugin.cacheManager.getAllTasks();
		let unlinkedCount = 0;

		for (const task of tasks) {
			if (!task.appleCalendarEventId) {
				continue;
			}

			if (deleteEvents) {
				try {
					await this.appleCalendarService.deleteEvent(
						settings.targetCalendarId,
						task.appleCalendarEventId
					);
				} catch (error) {
					console.warn(
						`[AppleTaskCalendarSync] Failed to delete event for ${task.path}:`,
						error
					);
				}
			}

			// Remove the event ID from task frontmatter
			await this.removeTaskEventId(task.path);
			unlinkedCount++;
		}

		new Notice(
			deleteEvents
				? this.plugin.i18n.translate(
						"settings.integrations.googleCalendarExport.notices.eventsDeletedAndUnlinked",
						{ count: unlinkedCount }
					)
				: this.plugin.i18n.translate(
						"settings.integrations.googleCalendarExport.notices.tasksUnlinked",
						{ count: unlinkedCount }
					)
		);
	}
}
