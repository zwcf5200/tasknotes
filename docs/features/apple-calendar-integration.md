# 苹果日历集成方案

[← 返回功能列表](../features.md)

本文档概述了使用 CalDAV 协议将苹果日历（iCloud Calendar）集成到 TaskNotes 的实施计划。

## 概述

苹果日历使用 CalDAV 协议进行远程访问，这与 Google Calendar 和 Microsoft Outlook 使用的 REST API 不同。此集成将允许用户：

- 查看 iCloud 日历事件和任务
- 将任务同步到苹果日历（双向同步）
- 支持在日历视图中拖放安排时间

## 技术方案

### 协议和标准

- **协议**：CalDAV (RFC 4791) - WebDAV 的日历扩展
- **认证方式**：基本认证（应用专用密码）
- **数据格式**：iCalendar (ICS)
- **iCloud CalDAV 端点**：
    - 服务器：`https://caldav.icloud.com:443`
    - 主用户路径：`/principals/{email}/`
    - 日历集合：`/calendars/{email}/{calendar-id}/`

### 架构对齐

现有的 `CalendarProvider` 抽象为添加苹果日历支持提供了良好的基础：

```typescript
// src/services/CalendarProvider.ts
abstract class CalendarProvider extends EventEmitter {
	abstract readonly providerId: string;
	abstract readonly providerName: string;

	abstract initialize(): Promise<void>;
	abstract listCalendars(): Promise<ProviderCalendar[]>;
	abstract getAllEvents(): ICSEvent[];
	abstract refresh(): Promise<void>;
	abstract updateEvent(calendarId, eventId, updates): Promise<ICSEvent>;
	abstract createEvent(calendarId, event): Promise<ICSEvent>;
	abstract deleteEvent(calendarId, eventId): Promise<void>;
	abstract createCalendar(summary, description?): Promise<string>;
}
```

### 推荐库：tsdav

**优势**：

- ✅ 纯 TypeScript，类型安全
- ✅ 同时支持 Node.js 和浏览器环境
- ✅ 内置 CalDAV/WebDAV/CardDAV 支持
- ✅ 包含 OAuth2 和基本认证辅助功能
- ✅ 活跃维护（最近 2 个月有更新）
- ✅ 完善的文档和示例

**安装**：

```bash
npm install tsdav
```

## 实施计划

### 第一阶段：基础集成（2-3 周）

#### 1.1 创建 AppleCalendarService

```typescript
// src/services/AppleCalendarService.ts
import { DAVClient } from "tsdav";
import { CalendarProvider, ProviderCalendar, EventDateTime } from "./CalendarProvider";
import { ICSEvent, CalendarEventData } from "../types";

export class AppleCalendarService extends CalendarProvider {
	readonly providerId = "apple";
	readonly providerName = "Apple Calendar";

	private plugin: TaskNotesPlugin;
	private client: DAVClient | null = null;
	private cache: Map<string, ICSEvent[]> = new Map();
	private calendars: ProviderCalendar[] = [];
	private refreshTimer: ReturnType<typeof setTimeout> | null = null;

	constructor(plugin: TaskNotesPlugin) {
		super();
		this.plugin = plugin;
	}

	/**
	 * 初始化与 iCloud CalDAV 服务器的连接
	 */
	async initialize(): Promise<void> {
		const { appleUsername, applePassword } = this.plugin.settings;

		if (!appleUsername || !applePassword) {
			console.warn("[AppleCalendar] 未配置凭据");
			return;
		}

		this.client = new DAVClient({
			serverUrl: "https://caldav.icloud.com",
			credentials: {
				username: appleUsername,
				password: applePassword,
			},
			authMethod: "Basic",
			defaultAccountType: "caldav",
		});

		await this.refresh();
		this.startAutoRefresh();
	}

	/**
	 * 从 iCloud 获取所有日历
	 */
	async listCalendars(): Promise<ProviderCalendar[]> {
		if (!this.client) return [];

		const calendars = await this.client.fetchCalendars();
		this.calendars = calendars.map((cal) => ({
			id: cal.href,
			summary: cal.displayName,
			description: cal.description,
			backgroundColor: cal.color,
			primary: cal.isPrimary,
		}));

		return this.calendars;
	}

	/**
	 * 将 DAV 日历事件转换为 ICSEvent 格式
	 */
	private convertToICSEvent(davEvent: any): ICSEvent {
		return {
			id: `apple-${this.extractCalendarId(davEvent.url)}-${davEvent.uid}`,
			subscriptionId: `apple-${this.extractCalendarId(davEvent.url)}`,
			summary: davEvent.summary,
			description: davEvent.description,
			start: davEvent.start,
			end: davEvent.end,
			location: davEvent.location,
			status: davEvent.status,
		};
	}

	/**
	 * 从启用的日历获取所有事件
	 */
	async refresh(): Promise<void> {
		if (!this.client) return;

		try {
			await this.listCalendars();
			const enabledCalendarIds = this.getEnabledCalendarIds();

			const allEvents: ICSEvent[] = [];
			for (const calendar of this.calendars) {
				if (!enabledCalendarIds.includes(calendar.id)) continue;

				const events = await this.client.listObjects({
					calendarUrl: calendar.id,
				});

				allEvents.push(...events.map((e) => this.convertToICSEvent(e)));
			}

			this.cache.set("all", allEvents);
			this.emit("data-changed");
		} catch (error) {
			console.error("[AppleCalendar] 刷新失败:", error);
			new Notice("刷新苹果日历失败");
		}
	}

	// ... 实现其他抽象方法
	async getAllEvents(): ICSEvent[] {
		return this.cache.get("all") || [];
	}

	getAvailableCalendars(): ProviderCalendar[] {
		return this.calendars;
	}

	async updateEvent(
		calendarId: string,
		eventId: string,
		updates: Partial<CalendarEventData>
	): Promise<ICSEvent> {
		if (!this.client) throw new Error("客户端未初始化");

		// 更新事件的实现
		// ...
	}

	async createEvent(calendarId: string, event: CalendarEventData): Promise<ICSEvent> {
		if (!this.client) throw new Error("客户端未初始化");

		// 创建事件的实现
		// ...
	}

	async deleteEvent(calendarId: string, eventId: string): Promise<void> {
		if (!this.client) throw new Error("客户端未初始化");

		// 删除事件的实现
		// ...
	}

	async createCalendar(summary: string, description?: string): Promise<string> {
		if (!this.client) throw new Error("客户端未初始化");

		// 创建日历的实现
		// ...
	}

	clearCache(): void {
		this.cache.clear();
	}

	destroy(): void {
		if (this.refreshTimer) {
			clearTimeout(this.refreshTimer);
		}
	}

	private getEnabledCalendarIds(): string[] {
		return this.plugin.settings.enabledAppleCalendars || this.calendars.map((cal) => cal.id);
	}

	private startAutoRefresh(): void {
		this.refreshTimer = setInterval(
			() => {
				this.refresh().catch((err) => {
					console.error("[AppleCalendar] 自动刷新失败:", err);
				});
			},
			15 * 60 * 1000
		); // 15 分钟
	}
}
```

#### 1.2 扩展设置

```typescript
// src/types/settings.ts
interface TaskNotesSettings {
	// 苹果日历配置
	appleUsername: string;
	applePassword: string; // 加密存储
	enabledAppleCalendars: string[];
	appleCalendarSyncTokens: Record<string, string>; // CTag/sync-token
}

// src/settings/defaults.ts
const DEFAULT_SETTINGS: TaskNotesSettings = {
	appleUsername: "",
	applePassword: "",
	enabledAppleCalendars: [],
	appleCalendarSyncTokens: {},
	// ... 现有设置
};
```

#### 1.3 更新设置 UI

在 `src/settings/tabs/integrationsTab.ts` 中添加苹果日历配置：

- 用户名输入（Apple ID 邮箱）
- 应用专用密码输入（附带生成说明）
- 启用/禁用开关
- 日历列表和选择

```typescript
const appleCalendarContainer = container.createDiv("apple-calendar-integration-container");
createCard(appleCalendarContainer, {
	heading: translate("settings.integrations.appleCalendar.header"),
	description: translate("settings.integrations.appleCalendar.description"),
	controls: [
		// 添加用户名/密码输入
		// 添加日历列表下拉菜单
		// 添加启用/禁用开关
	],
});
```

### 第二阶段：同步优化（1-2 周）

#### 2.1 CTag 增量同步

CalDAV 服务器提供 CTag（日历标签）用于检测日历级别的更改：

```typescript
private calendarCTags: Map<string, string> = new Map();

async refresh(): Promise<void> {
    const enabledCalendarIds = this.getEnabledCalendarIds();

    for (const calendar of this.calendars) {
        if (!enabledCalendarIds.includes(calendar.id)) continue;

        // 获取当前 CTag
        const ctag = await this.client.calendarCTag(calendar.id);
        const lastCtag = this.calendarCTags.get(calendar.id);

        // 如果日历未更改则跳过
        if (ctag === lastCtag) {
            continue;
        }

        // 仅获取已更改日历的事件
        const events = await this.client.listObjects({
            calendarUrl: calendar.id
        });

        this.calendarCTags.set(calendar.id, ctag);
        // 更新缓存...
    }
}
```

#### 2.2 ETag 冲突检测

使用 ETag（实体标签）在更新期间进行冲突检测：

```typescript
async updateEvent(
    calendarId: string,
    eventId: string,
    updates: Partial<CalendarEventData>
): Promise<ICSEvent> {
    // 获取带有 ETag 的当前事件
    const currentEvent = await this.client.fetchEvent(eventId);

    try {
        // 使用 If-Match 头部更新
        const updated = await this.client.updateObject({
            href: eventId,
            data: /* iCalendar 数据 */,
            headers: {
                'If-Match': currentEvent.etag
            }
        });

        return this.convertToICSEvent(updated);
    } catch (error) {
        if (error.status === 412) {
            // 冲突 - 处理版本不匹配
            throw new Error('日历事件已被另一个客户端修改');
        }
        throw error;
    }
}
```

### 第三阶段：任务导出（1 周）

实现类似于 Google Calendar 导出的双向同步：

```typescript
// src/services/TaskCalendarSyncService.ts
// 扩展以支持苹果日历
private appleCalendarService?: AppleCalendarService;

async syncTaskToCalendar(task: TaskInfo): Promise<void> {
    const settings = this.plugin.settings.appleCalendarExport;

    if (!settings.enabled) {
        return;
    }

    // 在苹果日历中创建或更新事件
    if (task.appleCalendarEventId) {
        await this.appleCalendarService.updateEvent(
            settings.targetCalendarId,
            task.appleCalendarEventId,
            /* 事件数据 */
        );
    } else {
        const createdEvent = await this.appleCalendarService.createEvent(
            settings.targetCalendarId,
            /* 事件数据 */
        );

        // 在任务中存储事件 ID
        await this.taskService.updateTask(task.path, {
            appleCalendarEventId: createdEvent.id
        });
    }
}
```

### 第四阶段：UI 和体验（1 周）

1. 在日历视图中显示苹果日历事件
2. 添加同步状态指示器
3. 实现任务导出到苹果日历
4. 用户文档和错误消息

## 风险评估

| 风险         | 影响   | 缓解措施                                         |
| ------------ | ------ | ------------------------------------------------ |
| **文档稀缺** | ⭐⭐⭐ | 依赖成熟的 tsdav 库和 RFC 文档                   |
| **认证变更** | ⭐⭐⭐ | Apple 可能弃用应用专用密码，需准备支持 OAuth 2.0 |
| **同步性能** | ⭐⭐   | 实现本地缓存 + CTag 检测机制                     |
| **时区处理** | ⭐⭐⭐ | 使用 IANA 时区标识符；依赖 iCal 库解析           |
| **错误恢复** | ⭐⭐   | 实现重试逻辑 + 冲突解决机制                      |

## 关键决策

### 认证方式

**当前**：应用专用密码
**未来**：可能需要支持 OAuth 2.0（如果 Apple 更新政策）

**用户指导要求**：

1. 用户必须在 iCloud 设置中生成应用专用密码
2. 需要在设置 UI 中提供清晰的说明

### 库选择

**推荐**：`tsdav`
**理由**：

- 比替代方案维护更活跃
- 更完整的 CalDAV 实现
- 原生 TypeScript 支持

### 功能范围

**MVP**：

- ✅ 读取 iCloud 日历事件
- ✅ 创建/更新/删除事件
- ✅ 基本同步（全量刷新）

**v2.0**：

- ✅ CTag 增量同步
- ✅ 递归事件支持
- ✅ 任务导出到苹果日历

## 开发估算

| 阶段                | 持续时间   | 工作量 |
| ------------------- | ---------- | ------ |
| 第一阶段：基础集成  | 2-3 周     | 高     |
| 第二阶段：同步优化  | 1-2 周     | 中等   |
| 第三阶段：任务导出  | 1 周       | 中等   |
| 第四阶段：UI 和体验 | 1 周       | 中等   |
| **总计**            | **5-7 周** |        |

## 测试策略

### 单元测试

```typescript
// tests/unit/services/AppleCalendarService.test.ts
describe("AppleCalendarService", () => {
	it("应该将 DAV 事件转换为 ICSEvent", () => {
		// 测试事件转换
	});

	it("应该处理认证错误", () => {
		// 测试错误处理
	});

	it("应该使用 CTag 跳过未更改的日历", () => {
		// 测试增量同步
	});
});
```

### 集成测试

创建模拟 CalDAV 服务器或使用 iCloud 测试账户进行测试：

- 测试认证流程
- 测试日历列表
- 测试事件 CRUD 操作
- 测试同步冲突场景

## 翻译键

在所有语言文件 `src/i18n/resources/` 中添加：

```typescript
// src/i18n/resources/zh.ts
appleCalendar: {
    header: "苹果日历",
    description: "使用 CalDAV 连接到您的 iCloud 日历",
    username: "Apple ID（邮箱）",
    password: "应用专用密码",
    passwordHelp: "在 iCloud 设置 → 密码 → 应用专用密码中生成应用专用密码",
    calendars: "苹果日历",
    connect: "连接",
    disconnect: "断开连接",
    enabled: "已启用",
    notices: {
        refreshFailed: "刷新苹果日历失败",
        authFailed: "认证失败。请检查您的凭据。",
        syncComplete: "苹果日历同步完成"
    }
}
```

## 总结

**可行性**：✅ 技术上可行
**复杂度**：⭐⭐（中等）
**预计工作量**：5-7 周（完整实现）
**关键依赖**：`tsdav` 库（推荐）

现有架构为添加苹果日历支持提供了良好的基础。主要挑战在于 CalDAV 协议的复杂性（XML/HTTP）和 iCloud 的增量同步机制。建议先实现基本功能，验证用户体验，然后逐步优化同步性能。

## 参考资料

- [RFC 4791 - CalDAV](https://datatracker.ietf.org/doc/html/rfc4791)
- [RFC 2616 - ETag](https://datatracker.ietf.org/doc/html/rfc2616)
- [tsdav 文档](https://tsdav.vercel.app/)
- [Apple iCloud CalDAV 指南](https://support.apple.com/guide/icloud/mc6d6819c5a/icloud)
- [CalDAV 开发者指南](https://developers.google.com/workspace/calendar/caldav/v2/guide)
