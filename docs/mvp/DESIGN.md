# CalDAV MVP 验证计划

## 目的

创建独立的验证程序，在不依赖 TaskNotes 主项目的情况下，验证 Apple iCloud Calendar CalDAV 集成的关键技术点。

## 设计原则

1. **独立性**：不依赖 Obsidian 插件环境
2. **简单性**：最小化依赖，快速验证
3. **完整性**：覆盖所有关键功能
4. **可扩展性**：易于添加新测试

## 架构设计

### 核心组件

#### 1. CalDAVClient（客户端封装）

**职责**：

- 封装 tsdav 库的复杂性
- 提供简洁的 API 接口
- 处理认证和连接管理
- 数据格式转换

**主要方法**：

```typescript
- initialize(): Promise<void>          // 初始化连接
- listCalendars(): Promise<Calendar[]>  // 列出日历
- fetchEvents(href, days): Promise<Event[]>  // 获取事件
- createEvent(href, data): Promise<Event>    // 创建事件
- updateEvent(href, uid, data): Promise<Event>  // 更新事件
- deleteEvent(href, uid): Promise<void>    // 删除事件
```

#### 2. CalDAVTester（测试套件）

**职责**：

- 编排测试流程
- 验证功能正确性
- 显示测试结果
- 清理测试数据

**测试流程**：

1. 连接测试 → 验证认证
2. 列出日历 → 验证读取能力
3. 读取事件 → 验证数据解析
4. 创建事件 → 验证写入能力
5. 读取新事件 → 验证创建成功
6. 更新事件 → 验证更新能力
7. 删除事件 → 验证删除能力

### 验证场景

#### 场景 1：基础连接验证

**目标**：验证能成功连接并认证到 iCloud CalDAV

**步骤**：

1. 读取环境变量中的凭据
2. 创建 DAVClient
3. 尝试获取日历列表
4. 验证返回结果

**成功标准**：

- 无认证错误
- 返回至少一个日历

#### 场景 2：日历列表验证

**目标**：验证能正确解析和显示所有日历

**步骤**：

1. 调用 listCalendars()
2. 验证返回数据结构
3. 检查必要字段（href, displayName）

**成功标准**：

- 返回正确的日历数量
- 每个日历包含必要字段

#### 场景 3：事件读取验证

**目标**：验证能正确读取日历事件

**步骤**：

1. 选择一个日历
2. 获取指定时间范围内的事件
3. 验证事件数据结构

**成功标准**：

- 正确解析 iCalendar 格式
- 事件时间信息准确
- 支持中文和特殊字符

#### 场景 4：事件创建验证

**目标**：验证能成功创建新事件

**步骤**：

1. 生成测试事件数据
2. 调用 createEvent()
3. 读取回来验证存在

**成功标准**：

- 事件成功创建
- 返回有效的 UID
- 能在 Apple Calendar 中看到

#### 场景 5：事件更新验证

**目标**：验证能更新现有事件

**步骤**：

1. 使用创建的事件 UID
2. 修改事件属性（标题、描述）
3. 验证更新成功

**成功标准**：

- 更新成功无冲突
- 新值正确反映

#### 场景 6：事件删除验证

**目标**：验证能删除事件

**步骤**：

1. 使用创建的事件 UID
2. 调用 deleteEvent()
3. 验证事件已删除

**成功标准**：

- 删除成功
- 事件不再存在

#### 场景 7：实时同步验证

**目标**：验证能检测外部日历变化

**步骤**：

1. 启动定时同步
2. 在外部修改日历
3. 检测变化并显示

**成功标准**：

- 检测到事件数量变化
- 新事件正确显示

### 技术实现细节

#### 环境配置

```env
APPLE_ID=user@example.com           # Apple ID 邮箱
APPLE_APP_PASSWORD=xxxx-xxxx-xxxx-xxxx  # 应用专用密码
TIME_RANGE_DAYS=30                    # 时间范围（天）
SYNC_INTERVAL_MS=300000               # 同步间隔（5分钟）
```

#### 数据结构

```typescript
interface Calendar {
	href: string; // 日历 URL
	displayName: string; // 显示名称
	description?: string; // 描述
	color?: string; // 颜色
	isPrimary: boolean; // 是否主日历
}

interface Event {
	uid: string; // 唯一标识
	summary: string; // 标题
	description?: string; // 描述
	start: Date; // 开始时间
	end: Date; // 结束时间
	location?: string; // 地点
	status?: string; // 状态
}
```

#### iCalendar 生成

```typescript
BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//TaskNotes CalDAV MVP//EN
CALSCALE:GREGORIAN
METHOD:PUBLISH
BEGIN:VEVENT
UID:{uid}
SUMMARY:{summary}
DESCRIPTION:{description}
DTSTART:{ISO timestamp}
DTEND:{ISO timestamp}
LOCATION:{location}
STATUS:CONFIRMED
END:VEVENT
END:VCALENDAR
```

### 使用流程

#### 开发者验证流程

1. **准备环境**

```bash
cd docs/mvp
npm install
cp .env.example .env
# 编辑 .env 填入凭据
```

2. **运行完整测试**

```bash
npm run dev
# 或
npm run build && npm test
```

3. **单独测试功能**

```bash
npm run test:list      # 列出日历
npm run test:read      # 读取事件
npm run test:create    # 创建事件
npm run test:sync      # 同步测试
```

4. **验证检查**

- 检查终端输出
- 在 Apple Calendar 中验证事件
- 检查错误日志

### 成功标准

MVP 被认为成功当且仅当：

✅ 所有 7 个测试场景通过
✅ 无关键错误或崩溃
✅ 测试数据正确清理
✅ 能在外部看到创建的事件
✅ 同步测试能检测到变化

### 失败处理

#### 认证失败

- 检查凭据是否正确
- 确认 2FA 已启用
- 重新生成应用专用密码

#### 连接失败

- 检查网络连接
- 检查 iCloud 服务状态
- 验证 CalDAV 端点

#### 数据解析失败

- 检查 iCalendar 格式
- 验证时区处理
- 检查特殊字符编码

### 下一步决策

#### 如果 MVP 成功

1. ✅ 技术方案可行
2. ✅ tsdav 库适合项目
3. ✅ 可以开始主项目集成
4. ✅ 参考客户端代码实现

#### 如果 MVP 失败

1. 分析失败原因
2. 评估替代方案
3. 调整技术栈
4. 重新设计方案

## 维护指南

### 添加新测试

1. 在 `src/` 创建新的测试文件
2. 在 `package.json` 添加脚本
3. 更新 README.md
4. 在测试套件中集成

### 更新依赖

```bash
npm update
npm run build
npm test
```

### 调试技巧

1. 添加 `console.log()` 查看中间数据
2. 使用 `--inspect` 启用调试器
3. 检查 `dist/` 目录中的编译结果

## 文档

- **README.md**：用户使用指南
- **DESIGN.md**：本文件，设计文档
- **src/client.ts**：客户端实现
- **src/tester.ts**：测试实现

## 参考资料

- [tsdav Documentation](https://tsdav.vercel.app/)
- [CalDAV RFC 4791](https://datatracker.ietf.org/doc/html/rfc4791)
- [iCalendar RFC 5545](https://datatracker.ietf.org/doc/html/rfc5545)
- [Apple iCloud CalDAV Guide](https://support.apple.com/guide/icloud/mc6d6819c5a/icloud)
