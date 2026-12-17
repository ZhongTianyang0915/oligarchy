# Oligarchy · 寡政

**Write once in a dated journal, edit the same passage in a topic note, and see the change in both places.** Oligarchy also helps you plan tasks against a daily time budget and see how much of a monthly bill belongs to any date range. It runs offline on Windows and Android.

Oligarchy takes its name from *The Theory and Practice of Oligarchical Collectivism*.

[**Project**](https://github.com/ZhongTianyang0915/oligarchy) · [**Published releases**](https://github.com/ZhongTianyang0915/oligarchy/releases) · [**简体中文**](#简体中文)

[**Noncommercial license**](LICENSE) · [**Privacy**](PRIVACY.md) · [**Credits**](NOTICE)

Source is available for noncommercial use. Redistribute with credit to the original author, ZhongTianyang0915. Identify modified builds and describe your changes. Commercial use requires separate permission.

[**Download for Windows or Android**](https://github.com/ZhongTianyang0915/oligarchy/releases/latest) · [**What's new**](CHANGELOG.md) · [**Report an issue**](https://github.com/ZhongTianyang0915/oligarchy/issues)

![A dated journal entry linked to City walks in the Windows Matrix theme](docs/images/journal.png)

**One entry, two views.** Select the linked passage in the journal and follow the topic label to work on it alongside related entries. Follow the date to return to its original context.

| Plan within a time budget | See where the money went |
| --- | --- |
| [![Hours available and estimated time by day](docs/images/planner.png)](docs/images/planner.png) | [![Spending by category and daily income and expenses](docs/images/report.png)](docs/images/report.png) |
| **Green or red** shows how the day's estimates compare with your available time. | Select a bar to see that period's amounts. Transfers and balance adjustments stay out of income and spending. |

All screenshots use the built-in demo.

## Choose your layout

Switch styles on the welcome screen or in **Settings → Appearance → Interface style**. **Classic** keeps the original panels. **Standard** softens the outlines. **Airy** shows a border only around the column you're working in. **Minimal** keeps short separators. Your palette and font stay the same.

[**Preview Airy in Tasks**](docs/images/airy.png) · [**Compare all four styles**](docs/images/styles.png)

## Try it in a minute

Choose **Explore the demo** on first launch, or find it in **Notes → Help**. In a narrow window, open **More** first. The demo and guided tour use temporary sample data. Leaving the demo discards your practice edits.

1. **Keep the context of a thought.** In the sample journal, type `walk Riverside café` on a new line and press Enter. The alias `walk` links that group of entries to **City walks**. Add an indented detail or edit the text from the topic. Return to the journal to see the same change under the original date.
2. **Plan a day that fits.** Give two tasks estimates of 30 and 45 minutes. Set the day’s time budget to 60 minutes. You can see the 15-minute overrun before you move a task. Tasks without estimates are still allowed. Task history keeps a daily view of your schedule.
3. **See the relevant share of a bill.** Record a 39 CNY phone bill for November. Filter to November 1–5 and the expense report includes 6.50 CNY. Wallet transfers keep your combined balance unchanged. To reconcile a wallet, enter its actual balance and Oligarchy records the difference.

## Finding things and keeping a copy

Press **Ctrl+K** to search across notes, tasks and transactions. Use **Ctrl+Shift+P** to find actions. In Notes, press **F11** to focus on the text and **Esc** to return. Use **More** to export one note or all notes as Markdown. Markdown includes attachment names only.

Oligarchy saves the previous state before the first change of each day and keeps the seven most recent days with changes. Before restoring, compare the record counts in the preview. Confirming replaces your data and saves one separate copy of the state immediately before the import. Keep a backup on another device as well.

## Using your own data

- Choose **Start writing** for a blank journal. You can change the interface language, save named themes and set a separate zoom level for each section.
- In Notes, choose **More** to export a backup of notes, tasks and accounts. Import replaces local data. Back up the destination first and keep copies of attachments. The Windows profile is in `%APPDATA%\Siji`. Close the app from the system tray before copying it.
- Sync is optional. Review the [**database schema**](work/notes-app/supabase-sync.sql) and use a Supabase project you control. Configure the project URL, publishable key and your own account on each device. Test with sample data first. Attachment files stay on the device. Keep independent backups.

## Common questions

**Where can I see references?** Select an entry and choose **More → Backlinks**. On an empty line, type `/` to insert a reference or open other editing shortcuts.

**Can I choose different currencies for different wallets?** The currency label applies to the whole ledger on this device. Changing the label does not convert balances, transactions or exports.

**What if I edit the same entry on two devices?** Sync merges independent changes. If the same text conflicts, compare it side by side and keep the device version, the cloud version or both on separate lines. Cancel to review the data before syncing again.

## Installing and building

**Windows x64** · Extract the full ZIP before launching `寡政.exe`. To upgrade, quit the old version from the notification area and extract the new ZIP into a fresh folder. Both use the same local profile.

**Android** · The public APK uses the release-signed package `local.guazheng.notes.stable`. Install it over the public 0.2.22 APK to keep your data. If you have a debug build such as 0.2.18, export a complete backup from the old app, install the new app alongside it, import the backup and verify your notes, tasks, accounts and attachments. Set up sync again before retiring the old app.

Compare the download with **SHA256SUMS.txt** on the release page. Windows binaries are unsigned.

- [**Windows**](work/notes-app) · Use Node.js 24. Run `npm ci`, `npm start` and `npm run smoke` from the desktop directory. To package on Windows x64, set `SIJI_RCEDIT` to the absolute path of [**rcedit**](https://github.com/electron/rcedit) and run `npm run package:win`.
- [**Android**](work/guazheng-android) · Keep both projects next to each other under `work`. Set `JAVA_HOME` to JDK 21 and `ANDROID_HOME` to an Android SDK with platform and build tools 36. Run `npm ci` and `npm run sync:android`. In `android`, run `.\gradlew.bat assembleStandardDebug` for testing. The release task `assembleStandardRelease` produces an unsigned APK. Use your own signing identity for independent builds.

---

## 简体中文

**在日记中写一次，在专题笔记中继续修改，两处保留同一组内容。** 寡政还可以根据每天可用的时间安排任务，按实际查询的天数分摊整月账单。Windows 和 Android 均可离线使用，无需注册。

取名源于《寡头政治集体主义的理论与实践》。

[**项目主页**](https://github.com/ZhongTianyang0915/oligarchy) · [**已发布版本**](https://github.com/ZhongTianyang0915/oligarchy/releases)

[**非商业许可**](LICENSE) · [**隐私声明**](PRIVACY.md) · [**署名与第三方声明**](NOTICE)

本项目公开源码，仅限非商业使用。再发布时须注明原作者 ZhongTianyang0915。修改版须明确标注并说明修改内容。商业使用须另行取得许可。

[**下载 Windows 或 Android 版**](https://github.com/ZhongTianyang0915/oligarchy/releases/latest) · [**更新记录**](CHANGELOG.md#简体中文) · [**反馈问题**](https://github.com/ZhongTianyang0915/oligarchy/issues)

![日记条目与城市观察专题联动](docs/images/journal.png)

**同一条内容，两种查看方式。** 在日记中选中已关联的段落，点击专题名称，即可把它和相关条目放在一起编辑。点击来源日期即可回到原文。

| 按时间预算安排任务 | 按日期查看实际分摊的费用 |
| --- | --- |
| [![每日任务和时间预算](docs/images/planner.png)](docs/images/planner.png) | [![支出分类与每日收支图表](docs/images/report.png)](docs/images/report.png) |
| 绿色表示当天时间够用，红色表示预计用时超出预算。 | 选择柱形查看对应时段的金额。转账和余额调整不计入收支。 |

截图均使用应用内置的演示数据。

### 选择界面样式

在欢迎页或“设置 → 外观 → 界面样式”中切换布局。**经典**保留原有面板，**标准**淡化边框，**轻盈**只给正在操作的栏目显示边框，**极简**保留短分隔线。切换布局不会改变配色和字体。

[**预览轻盈待办页**](docs/images/airy.png) · [**比较四种样式**](docs/images/styles.png)

### 一分钟体验

首次启动时选择“体验演示”，也可以从笔记页的“帮助”进入。窗口较窄或在手机上时，先打开“更多”。演示和新手教程使用独立的练习数据，退出后会自动清除。

1. **保留想法出现的日期和上下文。** 在演示日记中另起一行，输入“街 河岸散步”并按 Enter。“街”是“城市观察”的简称。这组内容会同时出现在专题里。在专题中修改文字或添加子条目，再回到日记，就能看到原日期下的内容也随之更新。
2. **判断一天的安排是否可行。** 给两项任务分别预留 30 和 45 分钟，再把当天的时间预算设为 60 分钟，便能看到超出的 15 分钟。任务可以不填预计时长，也能通过任务历史回看每天的安排。
3. **看清一段时间实际分摊的费用。** 把 39 元话费记在整个 11 月。筛选 11 月 1 日到 5 日时，支出只计入这五天分摊的 6.50 元。钱包间转账不会改变总余额。对账时输入实际余额，应用会自动记下差额。

### 查找内容与备份

按 **Ctrl+K** 可以搜索笔记、待办和账目。按 **Ctrl+Shift+P** 可以查找命令。阅读或编辑笔记时，按 **F11** 进入专注模式，按 **Esc** 返回。在“更多”菜单里可将当前笔记或全部笔记导出为 Markdown，附件只会保留名称。

每天第一次修改前，应用会保存修改前的数据，并保留最近七个有改动日期的备份。恢复前可以预览各类记录的数量。确认导入会替换本机数据，并另存一份导入前的备份。建议在其他设备上也保留一份备份。

### 数据与同步

- 选择“直接开始”即可打开空白日记。支持切换界面语言、保存命名主题，并为三个板块分别设置缩放比例。
- 在笔记页打开“更多”，可导出笔记、待办和记账的完整备份。导入会覆盖本机数据，请先备份目标设备，并另存重要附件。Windows 数据位于 `%APPDATA%\Siji`，复制前请从系统托盘退出应用。
- 同步为可选功能。请先检查[**数据库脚本**](work/notes-app/supabase-sync.sql)，使用自己的 Supabase 项目，在各设备填写项目地址、可发布密钥和个人账号。先用测试数据验证。附件文件保留在本机，请另外做好备份。

### 常见问题

**如何查看谁引用了某条笔记？** 选中条目，在“更多”中打开“反向链接”。也可以在空行输入 `/`，插入引用或调用其他编辑操作。

**可以为每个钱包设置不同的币种吗？** 显示币种适用于本机的整本账簿。更改单位不会换算余额、交易或导出金额。

**两台设备同时修改了同一条内容怎么办？** 同步会合并互不冲突的改动。正文有冲突时，可以并排比较，逐项保留本机或云端版本，也可以把两个版本分行保留。可先取消同步，核对后再试。

### 安装与构建

**Windows x64** · 完整解压后再启动 `寡政.exe`。升级时从系统托盘退出旧版，把新版解压到新文件夹，两者共用本机数据。

**Android** · 正式签名版的应用标识为 `local.guazheng.notes.stable`，可直接覆盖公开发布的 0.2.22 并保留数据。使用 0.2.18 等调试版的用户请先在旧版导出完整备份，保留旧版并安装新版，在新版导入备份。核对笔记、待办、账目和附件并重新配置同步后，再决定是否移除旧版。

请使用发布页中的 **SHA256SUMS.txt** 核对下载文件。Windows 可执行文件未签名。

- [**Windows 源码**](work/notes-app) · 使用 Node.js 24，在桌面版目录执行 `npm ci`、`npm start` 和 `npm run smoke`。打包时将 `SIJI_RCEDIT` 设为 [**rcedit**](https://github.com/electron/rcedit) 的绝对路径，再执行 `npm run package:win`。
- [**Android 源码**](work/guazheng-android) · 两个项目应并排放在 `work` 下。使用 JDK 21、Android SDK 36 和对应的构建工具，设置 `JAVA_HOME` 与 `ANDROID_HOME`。执行 `npm ci` 和 `npm run sync:android`，再进入 `android` 目录执行 `.\gradlew.bat assembleStandardDebug`。正式构建任务 `assembleStandardRelease` 生成未签名的安装包，独立构建请使用自己的签名密钥。
