# CalDAV MVP - 最小可行产品

这是一个独立的验证程序，用于测试 Apple iCloud Calendar 的 CalDAV 集成功能，不依赖 TaskNotes 主项目。

## 功能特性

- ✅ 连接到 iCloud CalDAV 服务器
- ✅ 列出所有可用日历
- ✅ 读取日历事件（支持时间范围过滤）
- ✅ 创建新事件
- ✅ 更新现有事件
- ✅ 删除事件
- ✅ 实时同步测试（监控日历变化）

## 前置要求

1. **Node.js** (v18 或更高版本)
2. **Apple ID** 启用了**双因素认证（2FA）**
3. **应用专用密码**

### 生成应用专用密码

1. 访问 [appleid.apple.com](https://appleid.apple.com)
2. 登录后，转到 **Sign-In and Security** → **App-Specific Passwords**
3. 点击 **Generate an App-Specific Password**
4. 输入标签（如 "TaskNotes MVP"）
5. 复制生成的密码（格式：`xxxx-xxxx-xxxx-xxxx`）

## 安装

```bash
# 进入 MVP 目录
cd docs/mvp

# 安装依赖
npm install
```

## 配置

1. 复制示例配置文件：

```bash
cp .env.example .env
```

2. 编辑 `.env` 文件，填入你的凭据：

```env
APPLE_ID=your_email@example.com
APPLE_APP_PASSWORD=xxxx-xxxx-xxxx-xxxx
```

## 使用

### 运行完整测试套件

运行所有关键功能的端到端测试：

```bash
# 开发模式（使用 tsx）
npm run dev

# 或编译后运行
npm run build && npm test
```

测试包括：

1. 连接到 iCloud CalDAV
2. 列出所有日历
3. 读取日历事件
4. 创建测试事件
5. 读取新创建的事件
6. 更新事件
7. 删除测试事件

### 单独测试功能

#### 列出日历

```bash
npm run build
npm run test:list
```

#### 读取事件

```bash
npm run build
npm run test:read
```

#### 创建测试事件

```bash
npm run build
npm run test:create
```

创建后，你可以在 Apple Calendar 应用中看到这个事件。

#### 实时同步测试

监控日历变化，当你在外部修改日历时，程序会自动检测：

```bash
npm run build
npm run test:sync
```

运行后：

1. 在另一个设备或浏览器中打开 iCloud Calendar
2. 创建/修改/删除事件
3. MVP 程序会自动检测并显示变化

## 项目结构

```
docs/mvp/
├── src/
│   ├── client.ts          # CalDAV 客户端封装
│   ├── tester.ts          # 测试套件
│   ├── index.ts           # 主入口（完整测试）
│   ├── list-calendars.ts  # 列出日历
│   ├── read-events.ts     # 读取事件
│   ├── create-event.ts    # 创建事件
│   └── sync-test.ts       # 同步测试
├── dist/                  # 编译输出
├── .env.example           # 环境变量示例
├── .env                   # 你的配置（不提交到 Git）
├── package.json
├── tsconfig.json
└── README.md              # 本文件
```

## 验证检查清单

使用此 MVP 可以验证以下关键功能：

### 1. 连接性验证

- [ ] 成功连接到 iCloud CalDAV 服务器
- [ ] 使用应用专用密码认证成功
- [ ] 处理网络错误和认证失败

### 2. 日历操作验证

- [ ] 列出所有用户的日历
- [ ] 识别主日历
- [ ] 获取日历元数据（名称、颜色、描述）

### 3. 事件操作验证

- [ ] 读取日历中的事件
- [ ] 按时间范围过滤事件
- [ ] 创建新事件
- [ ] 更新现有事件
- [ ] 删除事件

### 4. 同步验证

- [ ] 实时检测日历变化
- [ ] 处理多个日历
- [ ] 增量同步（使用 CTag/ETag）

### 5. 数据格式验证

- [ ] 正确解析 iCalendar (ICS) 格式
- [ ] 处理时区信息
- [ ] 处理递归事件（高级）

## 故障排除

### 认证失败

```
Error: Missing credentials
```

**解决方案**：

1. 检查 `.env` 文件是否存在
2. 确保 `APPLE_ID` 和 `APPLE_APP_PASSWORD` 已设置
3. 确保应用专用密码格式正确（`xxxx-xxxx-xxxx-xxxx`）

### 连接失败

```
Error: Failed to connect to CalDAV server
```

**解决方案**：

1. 检查网络连接
2. 确认 2FA 已启用
3. 重新生成应用专用密码
4. 检查 iCloud 服务状态

### 日历为空

```
Found 0 event(s)
```

**解决方案**：

1. 检查时间范围设置（默认：-7天到+30天）
2. 确认日历中有事件
3. 尝试扩大时间范围

## 下一步

### MVP 验证成功后

如果 MVP 测试全部通过，说明技术方案可行，可以在 TaskNotes 项目中实施集成：

1. 将 `CalDAVClient` 移植到 `src/services/AppleCalendarService.ts`
2. 实现 `CalendarProvider` 抽象接口
3. 集成到现有的设置 UI
4. 添加到日历视图
5. 实现任务导出功能

### 需要改进的点

1. **错误处理**：添加更详细的错误信息和恢复机制
2. **性能优化**：实现 CTag 增量同步
3. **缓存策略**：减少不必要的网络请求
4. **并发控制**：处理大量日历和事件
5. **递归事件**：支持重复事件的解析和处理

## 许可证

MIT

## 相关资源

- [tsdav 文档](https://tsdav.vercel.app/)
- [RFC 4791 - CalDAV](https://datatracker.ietf.org/doc/html/rfc4791)
- [Apple iCloud CalDAV 指南](https://support.apple.com/guide/icloud/mc6d6819c5a/icloud)
