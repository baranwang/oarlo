# 发版流程

工作流在 `.github/workflows/`，脚本在 `scripts/release/`，release-please 的配置在仓库根目录。各平台要等证书和密钥配好、打开对应的仓库变量后才会跑，见第 6 节。

## 1. 总览

- **release-please 只管版本号、changelog 和 tag。** 它按 conventional commits 算下一个版本，开一个发版 PR；合并后打 tag、建 GitHub Release。它不管 build 号：它唯一会改 build 号的 `expo` 策略也只是在发版那一刻从版本号推出来（Android `versionCode = 大版本×10000 + 小版本×100 + 补丁号`），一个版本只有一个 build 号。
- **build 号由 CI 生成，不进仓库**：`main` 上的提交数。所有平台和 OTA 包共用这一个数。
- **每次合并到 `main` 出内测版**：iOS 进 TestFlight，macOS 和 Android 进 GitHub 上的 `beta` 预发布。都不用审核。
- **只改了 TSX 的发版走 OTA**：NSH 签名的代码包，已装的 App 下次启动就用上，iOS 和 Android 也一样，不过商店审核。
- **攒够内容再合并发版 PR**：有原生改动的 App 出正式包，iOS 提审，macOS 和 Android 发到 GitHub Release。

## 2. 版本号和 build 号

| | 谁来定 | 放在哪 | 例子 |
|---|---|---|---|
| 版本号 | release-please | `.release-please-manifest.json`，同步到两个 `nsh.json`、三个 `Cargo.toml`、`claude-plugin/.claude-plugin/plugin.json` | `0.2.0` |
| build 号 | CI：`main` 上的提交数，加上可选的偏移量 | 不提交；打包时用 `--build` 传入。仓库里的 `"build": 1` 只给本地开发用 | `57` |
| 内测版本号 | CI：发版 PR 里的版本号，没有发版 PR 时用补丁号加一，再加 `-beta.<build>` | 不提交 | `0.2.0-beta.57`（iOS 只能用数字：`0.2.0`） |

为什么全部用同一个版本号：手机 App、桌面 App、bridge 和 Claude 插件之间有协议，各自一套版本号更难对上。

为什么 build 号用提交数：
- NSH 要求安装包和 OTA 包共用一条只增不减的 build 计数器。
- Play 要求 `versionCode` 递增，TestFlight 要求同一版本下 build 号不重复。
- 提交数同时满足这几条，iOS 和 Android 也天然一致。同一个提交出的安装包和 OTA 包 build 号相同：新装的 App 已经是这份代码，不会再跑同号的包；老版本的 App 会收到它。

要求：
- `main` 不强推，CI checkout 用 `fetch-depth: 0`。
- 同一个提交要重新上传时（比如 TestFlight 报 build 号已用过），在 Actions 里手动运行 Release，填 `build_offset`；要长期生效就设仓库变量 `BUILD_OFFSET`。
- 内测 build 用"下一个版本"：Apple 在某个版本上架后，就不再接受这个版本号的新 build。

## 3. 通道

| 通道 | 触发 | iOS | Android | macOS | Windows |
|---|---|---|---|---|---|
| 内测 | 每次 push 到 `main`（只改了 `docs/` 和 `*.md` 时跳过） | TestFlight 内部测试组 | `beta` 预发布里的 APK | `beta` 预发布；装了 beta 版的 Mac 跟着 beta 频道自动更新 | `beta` 预发布里的 `.zip`，同样跟 beta 频道 |
| OTA | 发版，且这个 App 自上个版本以来只改了 TSX | 下次冷启动生效 | 下次冷启动生效 | 下次启动生效 | 下次启动生效 |
| 正式版 | 发版，且这个 App 有原生改动 | 提审（`--submit --release phased`，通过后 7 天逐步放量） | GitHub Release 里的 APK（官网链接到这里） | GitHub Release，应用内提示更新 | GitHub Release 里的 `.zip`，应用内提示更新 |

### 3.1 OTA 还是完整包

`scripts/release/numbers.sh` 按 App 分开判断，对比上一个版本的 tag：

- 手机：`app/ext/`、图标、`mise.toml`（NSH 版本）、`app/nsh.json` 里除 `version` / `build` / `theme` / `tailwind` 以外的字段。
- 桌面：`desktop/ext/`、`bridge/`、`Cargo.lock`、图标、`mise.toml`、`desktop/nsh.json` 的同样字段。

都没动就只发 OTA，有任何一项改动就出完整包。第一个版本，以及 `nsh.json` 里还没有 `updater` 的 App，一律出完整包：只有带 `updater` 配置的安装包才收得到 OTA。

对 Oarlo 来说，手机 App 的大部分改动都能走 OTA。桌面 App 的核心是 bridge（Rust，直接链接进 App），所以 Mac 上 OTA 只覆盖设置窗口和菜单栏弹窗的界面。

### 3.2 App 里怎么更新

- 手机（`app/src/updates.ts`）：启动时和回到前台时静默检查 OTA 包，下载后下次冷启动生效。App 本身的更新走 App Store，Android 走官网的 APK。
- 桌面（`desktop/src/updates.ts`）：启动时和之后每 6 小时，先查 OTA 包，再用 NSH 自带的更新提示（`promptForUpdate`，Sparkle 那样的界面）提示新安装包。菜单栏弹窗里有"检查更新…"。版本号带 `-beta.` 的跟 beta 频道。
- 两个 App 在 `nsh.json` 里配好 `updater` 之前，这些检查什么都找不到，也不会报错。

### 3.3 macOS：签名后直接发 GitHub

不走 Mac App Store：桌面 App 要常驻 bridge、写 `~/.oarlo`、装 Claude 插件、启动 `cloudflared`，这些和 App Store 要求的沙盒冲突。

流程：Developer ID 签名、打成通用二进制（Intel 和 Apple 芯片都能跑）→ `notarytool` 公证 → `stapler` 钉上公证票据 → 打成 `.tar.gz`（给应用内更新）和 `.zip`（给人下载）→ 生成签名的 `desktop.json` 更新清单 → 上传。公证必须在生成清单之前做完，因为清单里记的是归档的 SHA-256。

## 4. release-please

- `release-please-config.json`：单个 component，`release-type: simple`，用 `extra-files` 同步所有版本号；`bootstrap-sha` 是 PR #1 的合并提交，之前的历史不算进 changelog。
- `.release-please-manifest.json`：当前版本，现在是 `0.1.0`。
- **提交信息要用 conventional commits**：`feat(phone): …`、`fix(bridge): …`、`feat!: …`（破坏性改动）。`chore:`、`docs:`、`ci:` 不会触发发版。1.0 之前，`feat` 升小版本，`fix` 升补丁号。
- release-please 用 GitHub 自带的 token 开的 PR 不会触发 CI。想让发版 PR 也跑 CI，就配一个 secret `RELEASE_PLEASE_TOKEN`（fine-grained PAT，给这个仓库的 contents 和 pull requests 写权限）。

## 5. 工作流

| 文件 | 触发 | 做什么 |
|---|---|---|
| `ci.yml` | 每个 PR，push 到 `main` | token 检查、`cargo test` 和 clippy、两个 App 的 `nsh test` |
| `release.yml` | push 到 `main`，或手动运行 | 跑 release-please；`numbers.sh` 算出 build 号、版本号、通道，以及每个 App 走 OTA 还是完整包；然后调用 `build.yml` |
| `build.yml` | 被 `release.yml` 调用 | 每个平台一个 job：`ios`、`macos`、`android`、`windows`；`desktop-manifest` 等 Mac 和 Windows 都打完，给两个平台写一份 `desktop.json`；外加 `ota` |
| `windows.yml` | 动到 bridge、桌面端、插件的 PR，push 到 `main` | Windows 上的 `cargo test`、Git Bash 下钩子能报到 daemon、打一个 `.zip` 当构建产物（不发版） |

macOS runner 在私有仓库按 10 倍计费，所以每个平台都有一个开关变量，没打开的平台不会启动 runner。Android 和 OTA 跑在 Ubuntu 上。

## 6. 一次性准备

在仓库的 Settings → Secrets and variables → Actions 里配置。配好一个平台，就把它的 `*_ENABLED` 变量设成 `true`。

### 6.1 Apple（iOS 和 macOS 共用）

开发者账号用 **BARANWANG LTD**（Team ID `T26HL649TA`），和 godwit 同一个。本机钥匙串里已有它的 Developer ID Application 证书；iOS 上架用的 Apple Distribution 证书还要在开发者后台新建。godwit 仓库已经配过同一个团队的 App Store Connect API key，可以用同一把（注意这里 `ASC_KEY_P8` 存的是 `.p8` 原文，godwit 存的是 base64）。

| 名字 | 类型 | 内容 |
|---|---|---|
| `APPLE_CERTS_P12` | secret | iOS 用："Apple Distribution" 证书连同私钥导出的 `.p12`，`base64 -i certs.p12 \| pbcopy` |
| `MAC_CERTS_P12` | secret | Mac 用："Developer ID Application" 证书连同私钥导出的 `.p12`，同样 base64 |
| `APPLE_CERTS_PASSWORD` | secret | 两个 `.p12` 共用的密码 |
| `ASC_KEY_ID`、`ASC_ISSUER_ID`、`ASC_KEY_P8` | secret | App Store Connect → 用户和访问 → 集成 → App Store Connect API，建一个"App 管理"权限的密钥；`ASC_KEY_P8` 是 `.p8` 文件的内容。上传 TestFlight、提审、公证都用它 |

### 6.2 iOS（`IOS_ENABLED`）

| 名字 | 类型 | 内容 |
|---|---|---|
| `IOS_PROFILE` | secret | `wang.baran.oarlo` 的 App Store 描述文件，`base64` 编码。要先在 BARANWANG LTD 的开发者后台建独立的 App ID，现在用的通配符 profile 不能上架 |
| `IOS_SIGN_IDENTITY` | variable | `Apple Distribution: BARANWANG LTD (T26HL649TA)`（已设好） |
| `ASC_APP_ID` | variable | App Store Connect 里这个 App 的数字 ID |
| `TESTFLIGHT_PUBLIC_GROUP` | variable | 外部测试组的 ID（`Beta`，公开链接 https://testflight.apple.com/join/3URTpTa9）：每个内测 build 处理完后加进去并提交 Beta 审核，失败只警告 |
| （内部测试组） | | 在 App Store Connect 里建一个内部组并打开"自动获得所有构建版本"，每个 build 会自动进去；流水线不指定组（nsh 自己加组那一步会 404） |

提审还需要商店信息（描述、截图等），放在 `app/nsh.json` 的 `"store"` 和 `app/store/` 里，见 NSH 的 [Publishing](https://nsh.dev/versions/v0.9.0/docs/publish)。没有这些时，内测照常能跑，提审那一步会失败。

### 6.3 macOS（`MACOS_ENABLED`）

| 名字 | 类型 | 内容 |
|---|---|---|
| `MAC_SIGN_IDENTITY` | variable | `Developer ID Application: BARANWANG LTD (T26HL649TA)`（已设好） |

证书和 API key 用 6.1 的。

### 6.4 Android（`ANDROID_ENABLED`）

| 名字 | 类型 | 内容 |
|---|---|---|
| `ANDROID_KEYSTORE` | secret | 发布用的密钥库，`base64` 编码。用 `keytool -genkeypair -v -keystore release.jks -alias oarlo -keyalg RSA -keysize 4096 -validity 36500` 生成，**离线备份好**：丢了之后，已装用户就再也收不到更新 |
| `ANDROID_KEYSTORE_PASSWORD` | secret | 密钥库密码 |
| `ANDROID_KEY_ALIAS` | variable | 上面的 `oarlo` |

### 6.5 应用内更新和 OTA 的密钥

```bash
mkdir -p ~/oarlo-keys && cd ~/oarlo-keys
nsh keygen root      # App 信任它。root.secret 只放离线存储，绝不进 CI、绝不提交
nsh keygen release   # 签 OTA 包，进 CI
nsh keygen update    # 签更新清单，进 CI
nsh certify --root root.secret --key release.pub --apps wang.baran.oarlo,wang.baran.oarlo.desktop -o release.cert
gh secret set NSH_RELEASE_KEY < release.secret
gh secret set NSH_RELEASE_CERT < release.cert
gh secret set NSH_UPDATE_KEY < update.secret
```

`release.cert` 365 天后过期，到期前用 root 重新认证一次（`nsh certify`），App 不用更新。

两个 `nsh.json` 的 `updater` 已经配好（公钥是 `update.pub` 和 `root.pub`，更新源是公开的 GitHub Release，仓库在 2026-12-18 转为公开）：

- 手机：`.../releases/latest/download/phone.json`
- 桌面：`.../releases/latest/download/desktop.json`，beta 频道是 `.../releases/download/beta/desktop.json`

私钥和证书（`root.secret`、`release.secret` 等）原件在 `~/oarlo-keys`，已备份在 1Password 的"Oarlo 发版密钥 (NSH + Android)"。

两个 App 在同一个仓库里发版，所以清单不叫默认的 `latest.json`，而是分别叫 `phone.json` 和 `desktop.json`。

### 6.6 Windows 签名

和 godwit 用同一套 Azure Artifact Signing：账号 `BARANWANG`（East US，资源组 `BaranWang`），证书配置 `BaranwangLtd`，用 BARANWANG LTD 已通过的标识验证，是整个公司通用的，godwit 也用它。证书主体是公司名（`CN=BARANWANG LTD, O=BARANWANG LTD, L=London, C=GB`），用户看到的发布者就是它，配置名不会出现在任何地方。账号是 Basic 套餐，每种类型只能有一个配置，所以别再另建；要加配置得升级套餐。签名权限在整个账号上（CI 的服务主体有 "Artifact Signing Certificate Profile Signer"），换配置不用重新授权。CI 用 OIDC 登录，不存密码：

1. 在 Azure 里 godwit 用的那个应用注册（Microsoft Entra ID → 应用注册）下，「证书和密码 → 联合凭据」加一条 GitHub Actions 凭据：组织 `baranwang`，仓库 `oarlo`，实体类型「分支」，分支 `main`。godwit 那条只信任 godwit 仓库。
2. 把同样的两个 ID 存到本仓库：`gh secret set AZURE_AD_APPLICATION_CLIENT_ID`、`gh secret set AZURE_AD_TENANT_ID`（值和 godwit 里的一样）。
3. 配置名默认 `BaranwangLtd`；要换就设变量 `WINDOWS_SIGN_PROFILE`（和 `WINDOWS_SIGN_ACCOUNT`、`WINDOWS_SIGN_ENDPOINT`）。

没配这两个 secret 时，Windows job 照常出包，只是不签名，日志里会有提示。签名覆盖 zip 里所有 `.exe` 和 `.dll`（`Oarlo.exe` 和 `bin/oarlo.exe`），由 `scripts/release/windows-zip.py` 和 `scripts/release/sign-windows.ps1` 完成，签好再打包，更新清单记录的是签名后的 SHA-256。

### 6.7 官网下载

官网直接读取本仓库 `baranwang/oarlo` 的公开 GitHub Releases，无需令牌、跨仓库同步或逐版重新部署。仓库仍为私有、尚无正式版或某个平台还没有安装包时，该平台显示「暂未开放下载」。

按平台查找正式版 `vX.Y.Z` 中已上传的 `Oarlo-X.Y.Z-macos.zip`、`Oarlo-X.Y.Z-windows-x86_64.zip` 和 `Oarlo-X.Y.Z-android.apk`。跳过草稿、预发布和热更新文件。如果新版本只更新部分平台，其他平台继续使用各自最近的完整包。iPhone 单独配置。

## 7. Android：先只发 APK

- **现在**：完整构建把 APK 放到 GitHub Release，官网使用最近一次有 APK 的正式版。手机 App 的 TSX 改动走 OTA，侧载安装的 App 也能收到。
- **Google Play 以后要上的话**：用公司注册组织账号。需要邓白氏编码（D-U-N-S，免费申请，最长约 30 天下来）、公司的法定名称、地址、电话要和注册文件完全一致、一个经过验证的官网，以及 25 美元的一次性费用。组织账号**不需要**个人账号那条"12 个测试者、连续 14 天封闭测试"的规定。上架时 NSH 有现成命令：`nsh package --format aab` 加 `nsh publish android`。
- **要留意的新规**：Google 要求侧载 APK 也来自经过验证的开发者。2026 年 9 月 30 日起在巴西、印尼、新加坡、泰国生效，2027 年起推向全球。即使不上 Google Play，到时也要在 Android Developer Console 做开发者验证、登记包名和签名密钥；没验证的 APK 只能用 ADB 或带警告的"高级流程"安装。这条只管 Google 认证的设备，国内大部分没有 Google 服务的手机不受影响。

## 8. Windows

`build.yml` 的 `windows` job（`WINDOWS_ENABLED` 控制，不需要任何密钥）：在 `windows-latest` 上编 `oarlo.exe`、`nsh package --target windows`，把 `oarlo.exe` 放进 zip 里 `Oarlo.exe` 旁边的 `bin/`，发到 GitHub Release。

- **为什么要带 `oarlo` 命令行**：Claude 的钩子调用 `~/.oarlo/bin/oarlo`，App 启动时从自己旁边的 `bin/` 找到它装过去（`bridge/src/setup.rs` 的 `find_cli`）；没有它，Claude 的会话到不了手机。放在 `bin/` 而不是 `Oarlo.exe` 旁边，是因为 Windows 不区分大小写，`oarlo.exe` 和 `Oarlo.exe` 会是同一个文件。macOS 同理，放在 `Contents/MacOS/bin/oarlo`（通用二进制，单独签名后再签外层）。
- **签名**：配好 6.6 后用 Azure Artifact Signing 签名、打时间戳，发布者显示为公司名。
- **暂缓**：MSIX 和 Microsoft Store（`nsh package --format msix` 加 `nsh publish windows`）。
- **已知限制**（来自移植时的结论）：没装 Git Bash 的电脑上 Claude 用 PowerShell 跑钩子，现有钩子命令跑不起来；npm 装的 `claude.cmd` 启动不了，原生安装器装的 `claude.exe` 可以；ChatGPT 桌面版接入只支持 macOS；还没在 Windows 真机上和手机配对过。

## 9. 风险和待验证

- **App Store 对热更新的规则**：Apple 允许下载解释执行的代码，前提是不改变 App 的主要用途、不绕开审核加功能。OTA 只用于修 bug 和小调整，新功能仍然走正式版提审。
- **OTA 包和旧安装包的兼容**：OTA 只保证跑在"上一个版本"的原生代码上。如果用户跳过了一个完整包的更新、还停在更早的安装包，又收到了依赖新原生代码的 TSX，这个包会在第一次启动失败时被 NSH 自动退回，但功能上可能出问题。真遇到时，可以在 TSX 里对照 `shellInfo().build` 判断。
- **还没在 CI 上实际跑过的部分**：证书、API key、密钥库都还没配，`ios`、`macos`、`android`、`ota` 四个 job 都还没真正执行过。第一次打开每个平台时要盯一下。其中：
  - `nsh update-manifest` 能不能识别带 `-beta.N` 的版本号和 `universal` 架构的归档名；
  - 清单改名成 `phone.json` / `desktop.json` 后，App 能不能在旁边找到 `.sig`；
  - Android 的 Rust 交叉编译在 Ubuntu runner 上需要的 NDK 设置。
- **TestFlight 的 build 90 天过期**；外部测试组每个新版本的第一个 build 要过 Beta 审核，所以内测只发内部测试组。
- **没有桌面端的主机**（服务器）上的 `oarlo` 命令行怎么分发，这次没做；可以在发版时把各平台的二进制附在 Release 里。

## 参考

- NSH：[Publishing](https://nsh.dev/versions/v0.9.0/docs/publish)、[App Updates](https://nsh.dev/versions/v0.9.0/docs/app-updates)、[OTA Updates](https://nsh.dev/versions/v0.9.0/docs/ota-updates)
- release-please：[Customizing](https://github.com/googleapis/release-please/blob/main/docs/customizing.md)、[Expo 的 build 号算法](https://github.com/googleapis/release-please/blob/main/src/updaters/expo/app-json.ts)
- Google：[Android developer verification](https://developer.android.com/blog/posts/android-developer-verification-rolling-out-to-all-developers-on-play-console-and-android-developer-console)
