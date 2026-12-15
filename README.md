# Oligarchy · 寡政

An offline-first notebook, task list and personal ledger for Windows and Android. Keep dated journal entries, search notes, check off tasks and record transactions without signing in. The desktop Notes view also includes a Matrix theme with animated rain.
（The Theory and Practice of Oligarchical Collectivism）
**[Download builds](https://github.com/OzakiKoyo/oligarchy/releases/latest)** · **[简体中文](#简体中文)**

## Run

- **Windows x64 1.0.41** — Extract the entire ZIP and run `寡政.exe` inside the extracted folder. Keep the accompanying resources. The application stores its default profile under `%APPDATA%\Siji`. Back it up with the app closed before upgrading.
- **Android 0.2.18** — The standard APK is a **debug-signed test build** for Android 7.0 and later. It is debuggable. Use sample data for testing. Back up existing data before changing builds. Android may reject an update signed with a different key. Do not uninstall a previous build until its data is backed up.
- Compare the file's SHA-256 with SHA256SUMS.txt in the release. The Windows build is unsigned. These are independent project builds, not store distributions.

## Data and sync

The apps work locally. For optional manual sync, review **[the SQL schema](work/notes-app/supabase-sync.sql)** and apply it in a dedicated Supabase project you control. Create a user in Supabase Auth. Supply the project HTTPS URL, publishable key and that user's login inside the apps. Never embed a service-role key in a client. Test with empty profiles before syncing valuable data. Sync is not a backup.

This public build omits personal seed notes, user profiles, sync credentials and private signing keys. Desktop and Android share the renderer. The mobile build excludes desktop rain.

## Build from source

Keep both directories under `work`. Use Node.js 24, npm and Windows PowerShell.

- **[Desktop source](work/notes-app)** — run `npm ci`, then `npm start`. Run `npm run smoke` for an isolated functional check. To package on Windows x64, set `SIJI_RCEDIT` to the absolute path of **[rcedit](https://github.com/electron/rcedit)** and run `npm run package:win`. The ZIP appears under `outputs`.
- **[Android source](work/guazheng-android)** — set JAVA_HOME to JDK 21 and ANDROID_HOME to an Android SDK with platform 36 and build tools. Run `npm ci`, then `npm run sync:android`. In the android directory run `.\gradlew.bat assembleStandardDebug`. Find the APK under `app/build/outputs/apk/standard/debug`. Capacitor generates the web assets and plugin configuration during sync.

---

## 简体中文

寡政是一款以本地存储为主的笔记、待办和记账应用。无需登录即可撰写按日期整理的日记、搜索笔记、管理待办、记录收支。Windows 版笔记页支持 Matrix 主题和动态字符雨。
（《寡头政治集体主义的理论与实践》）
### 下载安装

前往 **[版本发布页](https://github.com/OzakiKoyo/oligarchy/releases/latest)**，选择对应平台，并用 SHA256SUMS.txt 核对下载文件。

- **Windows x64 1.0.41** — 完整解压 ZIP，在解压目录中运行“寡政.exe”。请保留配套资源文件。默认数据目录为 `%APPDATA%\Siji`，升级前请关闭应用并备份。此版本未进行 Windows 代码签名。
- **Android 0.2.18** — 标准版 APK 适用于 Android 7.0 及以上。这是**使用调试签名的测试版**，允许调试，建议使用示例数据测试。不同签名可能导致无法覆盖安装。请先备份数据，不要直接卸载原版。

### 数据与同步

默认离线使用。若需手动同步，可在自己管理的独立 Supabase 项目中检查并执行 **[数据库脚本](work/notes-app/supabase-sync.sql)**，在 Supabase Auth 创建用户，再在应用内填写项目 HTTPS 地址、publishable key 和该用户的登录信息。切勿在客户端填写 service-role 密钥。建议先用空白资料测试同步，并定期独立备份。

公开版不含个人预置笔记、用户数据、同步凭据或私有签名密钥。两端共用界面代码，手机版不加载桌面字符雨。

### 从源码构建

请保留 work 下的两个同级目录，使用 Node.js 24、npm 和 Windows PowerShell。

- **[桌面端](work/notes-app)** — 在该目录运行 `npm ci`，然后运行 `npm start`。使用 `npm run smoke` 执行隔离测试。打包时将 SIJI_RCEDIT 设置为 **[rcedit](https://github.com/electron/rcedit)** 的绝对路径，运行 `npm run package:win`，生成的 ZIP 位于 outputs 目录。
- **[安卓端](work/guazheng-android)** — 将 JAVA_HOME 指向 JDK 21，ANDROID_HOME 指向安装了平台 36 和构建工具的 Android SDK。依次运行 `npm ci` 和 `npm run sync:android`，然后进入 android 目录执行 `.\gradlew.bat assembleStandardDebug`。APK 位于 `app/build/outputs/apk/standard/debug`。网页资源和插件配置由 Capacitor 在同步时生成。
