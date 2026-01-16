# TaskNotes - 代理开发指南

本文档为在此代码库中工作的 AI 代理提供关键信息和指南。

## 构建和测试命令

### 基本命令

- `npm run build` - 生产构建（包括类型检查和代码构建）
- `npm run dev` - 开发构建（不含类型检查）
- `npm run lint` - 运行 ESLint 检查代码质量
- `npm run lint:fix` - 自动修复可修复的 lint 问题
- `npm run format` - 使用 Prettier 格式化代码
- `npm run typecheck` - 运行 TypeScript 类型检查（不生成输出）

### 测试命令

- `npm test` - 运行所有测试
- `npm run test:watch` - 监视模式（文件变化时自动重新运行）
- `npm run test:unit` - 仅运行单元测试
- `npm run test:integration` - 仅运行集成测试
- `npm run test:performance` - 性能测试
- `npm run test:coverage` - 生成覆盖率报告

### 运行单个测试

使用 Jest 模式匹配运行特定测试：

```bash
# 通过测试名称
jest --testNamePattern="should create task with valid data"

# 通过测试文件
jest tests/unit/services/TaskService.test.ts

# 通过测试文件中的特定测试
jest tests/unit/services/TaskService.test.ts -t "test name"
```

## 代码风格和格式化

### 格式化规则（Prettier）

- 使用 **tabs**，宽度 4
- **必需分号**
- **双引号**（单引号 false）
- 尾随逗号：es5
- 打印宽度：100 字符
- 箭头函数参数：始终加括号
- 行尾：lf

### TypeScript 配置

- **严格类型检查**：`strictNullChecks` 启用
- **禁止隐式 any**：`noImplicitAny` 启用
- **ES6 目标**：代码编译到 ES6
- **模块系统**：ESNext
- 允许装饰器和元数据（用于依赖注入）

## 命名约定

### 类和类型

- **类名**：PascalCase（如 `TaskService`、`TaskInfo`）
- **接口**：PascalCase，通常以 `I` 前缀开头（如 `IWebhookNotifier`）或直接使用（如 `TaskInfo`）
- **类型别名**：PascalCase（如 `TaskSortKey`、`FilterCondition`）
- **枚举**：PascalCase（如果使用）

### 变量和函数

- **变量和函数**：camelCase（如 `createTask`、`taskId`）
- **私有成员**：使用下划线前缀（如 `_privateMethod`、`_cache`）
- **常量**：UPPER_SNAKE_CASE（如 `MINI_CALENDAR_VIEW_TYPE`、`EVENT_DATA_CHANGED`）
- **布尔变量**：以 `is`、`has`、`should` 等前缀开头（如 `isCompleted`、`hasChildren`）

### 文件命名

- **TypeScript 文件**：PascalCase（如 `TaskService.ts`、`TaskInfo.ts`）
- **测试文件**：添加 `.test.ts` 后缀（如 `TaskService.test.ts`）
- **工具文件**：camelCase 或小写（如 `dateUtils.ts`、`helpers.ts`）

## 导入组织

导入按以下顺序组织，用空行分隔：

1. 标准库和 Node.js 模块
2. Obsidian 核心模块
3. 第三方库（按字母顺序）
4. 本地模块（按相对路径组织）

```typescript
// 标准库
import { format } from "date-fns";

// Obsidian 核心
import { Notice, TFile, normalizePath } from "obsidian";
import { createDailyNote } from "obsidian-daily-notes-interface";

// 第三方库
import { format } from "date-fns";

// 本地类型
import { TaskInfo, TaskCreationData } from "../types";

// 本地服务
import { TaskService } from "../services/TaskService";

// 本地工具
import { formatDateForStorage } from "../utils/dateUtils";
```

## 架构和模式

### 服务层架构

项目使用服务层架构，每个服务负责特定领域：

- **TaskService** - 任务 CRUD 操作、状态管理
- **FilterService** - 过滤和排序逻辑
- **TaskStatsService** - 统计和分析
- **StatusManager**、**PriorityManager**、**FieldMapper** - 自定义配置
- **PomodoroService** - 番茄钟功能
- **ViewStateManager** - 视图状态持久化

服务通过依赖注入接收插件实例：

```typescript
export class TaskService {
	constructor(private plugin: TaskNotesPlugin) {}
}
```

### 事件系统

使用 Obsidian 的 Events API 进行组件间通信：

```typescript
// 发射事件
this.emitter.trigger(EVENT_TASK_UPDATED, taskData);

// 监听事件
this.registerEvent(
	this.emitter.on(EVENT_TASK_UPDATED, (data) => {
		// 处理事件
	})
);
```

## 错误处理

- **异常捕获**：始终使用 try-catch 包裹可能失败的异步操作
- **控制台日志**：使用 `console.error()` 记录错误详情
- **用户通知**：使用 Obsidian 的 `new Notice()` 向用户显示错误
- **从不吞掉错误**：避免空的 catch 块

```typescript
try {
	await this.doSomething();
} catch (error) {
	console.error("Error doing something:", error);
	new Notice("操作失败，请检查控制台");
	throw error; // 如果需要，重新抛出
}
```

## 国际化（i18n）

所有用户可见文本必须通过 i18n 系统：

```typescript
// 使用翻译键
const message = this.plugin.i18n.translate("commands.openTask");

// 带变量
const notice = this.plugin.i18n.translate("notices.taskCreated", {
	title: task.title,
});
```

翻译键定义在 `src/i18n/resources/` 下的语言文件中。

## 测试指南

### 测试结构

测试文件放置在 `tests/` 目录下：

- `tests/unit/` - 单元测试
- `tests/integration/` - 集成测试
- `tests/helpers/` - 测试辅助函数和 mock 工厂

### Mock 依赖

使用 Jest mock 外部依赖：

```typescript
jest.mock("../../../src/utils/dateUtils", () => ({
	getCurrentTimestamp: jest.fn(() => "2025-01-01T12:00:00Z"),
	getCurrentDateString: jest.fn(() => "2025-01-01"),
}));
```

### 测试模式

使用 `__mocks__` 目录为复杂依赖创建统一 mock：

- `tests/__mocks__/obsidian.ts` - Obsidian API
- `tests/__mocks__/date-fns.ts` - date-fns 库
- 其他第三方库

## 前端开发注意事项

此项目是 Obsidian 插件，前端工作涉及：

- **DOM 操作**：使用标准 DOM API，避免 jQuery
- **样式**：使用 CSS 类，避免内联样式
- **事件处理**：使用 Obsidian 的事件系统
- **异步操作**：始终正确处理 Promise

对于视觉/UI 变更，应委托给 `frontend-ui-ux-engineer` 代理。

## 常见陷阱

1. **类型安全**：从不使用 `as any` 或 `@ts-ignore`
2. **async/await**：确保所有异步操作都使用 try-catch
3. **清理**：在 `onunload()` 中清理所有事件监听器和定时器
4. **文件路径**：使用 `normalizePath()` 处理跨平台路径
5. **日期处理**：使用 `dateUtils.ts` 中的工具函数，确保时区一致性

## 提交前检查

在提交代码前，确保：

- [ ] `npm run typecheck` 通过（无类型错误）
- [ ] `npm run lint` 通过（或运行 `lint:fix`）
- [ ] 相关测试通过（`npm run test:unit` 或特定测试）
- [ ] 格式化代码（`npm run format`）
- [ ] 更新相关文档（如有需要）

## 项目结构

```
src/
├── api/           # HTTP API 路由和控制器
├── bases/         # Obsidian Bases 集成
├── components/    # UI 组件
├── editor/        # CodeMirror 编辑器扩展
├── i18n/          # 国际化系统
├── locales/       # 语言翻译文件
├── modals/        # 模态对话框
├── services/      # 业务逻辑服务
├── settings/      # 设置和配置
├── types/         # TypeScript 类型定义
├── utils/         # 工具函数
├── views/         # 视图实现
└── main.ts        # 插件入口
```
