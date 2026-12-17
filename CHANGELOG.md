# Release history · Oligarchy

## Windows 1.0.45 and Android 0.2.23

### Choose a layout

Choose a style on the welcome screen or under **Settings → Appearance → Interface style**. Existing installations start in **Classic**. Changing layouts keeps your colors and fonts. Save a named appearance preset to carry your layout preferences to another device with optional sync.

- **Classic** keeps the previous borders and controls.
- **Standard** uses faint outlines and lightly shaded buttons.
- **Airy** removes the desktop sidebar background and outlines a column when you hover over it or focus a control inside it.
- **Minimal** uses short separators in place of boxes.

### Task controls

In the three new layouts, open **⋯** beside the column title for time budgets, renaming or deletion where applicable. Use **Add task** for the full form or **Quick add** for a title. Empty dates no longer repeat a zero count. Unchecked task boxes have a black fill, except when the system controls high-contrast colors.

On phones, the sidebar stays opaque when it covers text. The task menu has a larger touch target. Matrix rain remains desktop-only.

### Upgrading

Back up your data first. On Windows, quit the running app from the notification area, extract the entire ZIP into a new folder and run `寡政.exe`. On Android, the signed APK updates the public 0.2.22 release in place. Users of the older debug build should follow the [**migration steps**](README.md#installing-and-building).

## Windows 1.0.44 and Android 0.2.22

Changes since the last public release, Windows 1.0.41 and Android 0.2.18.

### Added

- Try a Riverside journal with linked topic notes, a time budget and two wallets in an isolated demo. The guided tour works in English, Simplified Chinese and Traditional Chinese.
- Search across sections with **Ctrl+K**. Press **Ctrl+Shift+P** to find commands and **F11** for distraction-free writing. Use **Backlinks** or type `/` at the start of an empty line. Export one or all notes as Markdown.
- Review overdue one-time tasks together, reschedule them or cancel selected items. Hide empty dates, add a task in place and compare time estimates with the day's budget.
- Explore income, expenses and category shares for the selected period. View the daily share of a bill, mask amounts or choose a display currency. This setting never converts amounts.
- Test the sync connection and compare conflicting fields side by side. Keep both text versions on separate lines or select one side for each conflict.
- Preview imports, keep seven local daily restore points and a separate pre-import backup. Choose a backup if the app detects an unreadable workspace at startup.
- Check for public releases on demand and prepare a bug report under Settings → About.

### Improved

- Customize desktop toolbars, preview fonts and themes, and choose a layout density. Desktop Matrix uses one low-contrast rain layer behind all three views. Android keeps its top navigation and collapses secondary actions.
- The public Android APK now uses a separate, release-signed application ID. Follow the [**migration steps**](README.md#installing-and-building) before removing the previous test build.

### Fixed

- Search prioritizes exact titles. Editing shortcuts preserve the cursor when inserting a literal slash. Ledger summaries collapse before they overflow.

## Windows 1.0.41 and Android 0.2.18

[**Previous public build**](https://github.com/ZhongTianyang0915/oligarchy/releases/tag/desktop-1.0.41-android-0.2.18) with an unsigned Windows ZIP and a debug-signed Android test APK.

---

## 简体中文

### Windows 1.0.45 和 Android 0.2.23

**界面样式**

首次使用时可以在欢迎页选择样式，也可以随时打开“设置 → 外观 → 界面样式”。已有用户升级后默认保留经典布局。切换样式会保留配色和字体。保存为命名预设后，可通过可选的同步功能在其他设备上选用。

- **经典**保留原有边框和操作按钮。
- **标准**使用较淡的边框和按钮底色。
- **轻盈**让桌面侧栏背景透明，鼠标移入或键盘焦点进入栏目时才显示边框。
- **极简**使用短分隔线区分栏目。

**待办操作**

在三种新样式中，点击栏标题旁的“⋯”可查看时间预算、重命名或删除等可用操作。点击“添加任务”填写完整信息，也可以直接输入标题快速添加。空白日期不再重复显示零项任务。未选中的任务复选框采用黑色底色，系统强制使用高对比度配色时除外。

手机侧栏覆盖正文时保留不透明背景，栏目菜单的触控区域更大。Matrix 字符雨仍只在桌面版显示。

**升级说明**

请先备份数据。Windows 用户请从系统托盘退出应用，将整个压缩包解压到新文件夹，再运行 `寡政.exe`。Android 正式签名版可直接覆盖公开发布的 0.2.22。旧调试版用户请先阅读[**迁移说明**](README.md#安装与构建)。

### Windows 1.0.44 和 Android 0.2.22

以下内容相对于上次公开发布的 Windows 1.0.41 和 Android 0.2.18。

**新增**

- 使用独立演示空间体验日记与专题联动、每日时间预算及两个钱包。新手教程支持英语、简体中文和繁体中文。
- 按 **Ctrl+K** 全局搜索，按 **Ctrl+Shift+P** 查找命令，按 **F11** 专注写作。支持反向链接、在空行输入 `/` 打开快捷菜单，以及将单篇或全部笔记导出为 Markdown。
- 集中处理逾期的单次任务，批量改期或取消。支持隐藏空白日期、直接新增任务，并对比预计用时与当天时间预算。
- 按筛选时段查看收支趋势和支出分类占比，核对跨期账单的每日分摊金额。支持隐藏金额和选择显示币种，不换算金额。
- 测试同步连接，并排查看两端冲突。可逐项选择版本，也可将两份冲突正文分行保留。
- 导入前比较数据量，保留最近七个有改动日期的备份，并单独备份导入前的数据。启动时如发现工作区无法读取，可以选择备份恢复。
- 在“设置 → 关于”中手动检查更新、生成问题反馈模板。

**改进**

- 支持自定义桌面工具栏、预览主题与字体、调节界面密度。桌面 Matrix 主题的三个页面共用一层低亮度字符雨。手机保留首行导航并收起次要操作。
- Android 公开安装包改用正式签名和独立应用标识。移除旧测试版前，请先阅读[**迁移说明**](README.md#安装与构建)。

**修复**

- 搜索优先显示标题完全匹配的结果。插入斜杠时保留光标位置。记账摘要在宽度不足时自动收起。

### Windows 1.0.41 和 Android 0.2.18

[**上次公开版本**](https://github.com/ZhongTianyang0915/oligarchy/releases/tag/desktop-1.0.41-android-0.2.18) 提供未签名的 Windows 压缩包和调试签名的 Android 测试安装包。
