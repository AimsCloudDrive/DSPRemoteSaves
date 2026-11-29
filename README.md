# DSPRemoteSaves —— 戴森球计划云存档

戴森球计划（Dyson Sphere Program）的 BepInEx 云存档插件 + 全新 Rust 后端，采用国密算法（SM2/SM3/SM4）保护账号密码传输，支持多版本存档、网页管理端与用户门户。系统架构已更新：后端为纯 API（9998），前端由 Caddy 独立托管（9999），公网统一通过下方地址访问。

## 存档管理地址 / Save Management Portal

**https://dsp.saves.nevermonarch.cn**

- 在该地址注册/登录、管理云端存档；插件的 `Server → Remote ServerURL` 也填这个地址（**不要**带 `/dsp.saves/api` 路径）。
- **插件需要连接 `acc-server` 才能工作** —— 可直接使用上面的公共存档管理地址，也可按 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) 自建服务端。
- **Not plug-and-play:** the mod needs an `acc-server` backend — use the hosted portal above, or self-host it.
- 没有配置服务器地址时，游戏内面板会提示「未配置服务器地址」。

## 安装 / Installation

1. 安装 BepInEx（Thunderstore 上为 `xiaoye97-BepInEx`；手动装则把 `BepInEx/`、`winhttp.dll`、`doorstop_config.ini` 放到游戏根目录）
2. 把 `DSPRemoteSaves.dll` 放进 `BepInEx/plugins/DSPRemoteSaves/`
3. 在 [存档管理地址](https://dsp.saves.nevermonarch.cn) 注册账号；启动游戏后按 `F1` 打开配置，填写 `Server → Remote ServerURL` = `https://dsp.saves.nevermonarch.cn`、`User → Username`、`User → Password`
4. 按 `F8` 打开云存档同步面板

用 r2modman 安装会自动带上 BepInEx 依赖，装完只需填服务器信息即可。

## 功能

- **游戏内手动同步**：按 `F8`（或 `F1` → 云存档同步面板）打开定稿面板，逐行选择上传/下载；行内显示进度、剩余时间并可随时取消。**不再在启动/退出时自动传输**
- **版本管理**：每次上传形成版本链，支持回退与彻底删除
- **用户系统**：邮箱验证码注册/找回，Argon2id 密码哈希，JWT + tokenVersion 即时吊销
- **安全**：密码国密信封传输（SM2 信封 + SM4-ECB）、请求防重放、分片上传一次性令牌、限流
- **管理端**：用户管理、配额调整、全局存档检索、审计日志、密钥轮换
- **备份**：每日自动把 MongoDB dump 与存档归档上传 MinIO，保留 30 天
- **旧版后台上传器**：`Uploader/` 保留用于历史任务文件，2.2.0 起插件不再自动调用

## 仓库结构

```
DSPRemoteSaves.cs        游戏插件主体（BepInEx 5，.NET）
SmCrypto.cs              插件内自包含国密实现（SM2/SM3/SM4，零外部依赖）
Uploader/                旧版独立后台上传器（2.2.0 起不再由插件自动调用）
services/acc-rs/         后端（Rust/axum + MongoDB/Redis，纯 API 9998）
  ├─ crates/sm-envelope  国密库与密钥环
  ├─ crates/acc-server   纯 API 服务（任务/国密/存储）
  └─ crates/acc-cli      运维 CLI（建管理员/对账/备份恢复/密钥轮换）
services/web/            前端（Vue3 + Element Plus + Caddy:9999，与 acc-rs 同级独立目录）
docs/DEPLOYMENT.md       自部署完整流程（公网+内网 FRP 架构）
docs/RECOVERY.md         从备份恢复系统的逐步操作手册
docs/rust-rewrite-*.md   设计方案与实施校正
```

## 快速开始

1. **玩家**：把 `DSPRemoteSaves.dll` 放入 `BepInEx/plugins/`，在 `BepInEx/config/com.aims.remotesaves.cfg` 填写服务器地址 `https://dsp.saves.nevermonarch.cn`（自建服务则填自己的地址，**不带** API 路径）、账号密码；进入游戏后按 `F8` 打开面板
2. **服务端自部署**：见 [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)
3. **开发构建**：

```bash
# 插件
dotnet build DSPRemoteSaves.csproj -p:BepInExCoreDir="<含 BepInEx.dll 的目录>" -p:ManagedDir="<含 UnityEngine dll 的目录>"
# 后端 API（Rust，镜像监听 9998）
cd services/acc-rs && cargo build -p acc-server -p acc-cli
# 前端（Vue3 产物由 services/web/Dockerfile 交给 Caddy 托管在 9999）
cd services/web && npm install && npm run build
```

## 模组配置

配置文件：`BepInEx/config/com.aims.remotesaves.cfg`（首次启动自动生成，缺项自动补写）。

| 配置项 | 默认值 | 说明 |
| --- | --- | --- |
| `General` / `PanelHotkey` | `F8` | 打开/关闭云存档面板的快捷键 |
| `Server` / `Remote ServerURL` | 空 | 服务器地址，例如 `https://dsp.saves.nevermonarch.cn`（**不带** API 路径） |
| `User` / `Username`、`Password` | 空 | 账号密码（密码国密封装传输） |
| `Performance` / `SyncFileExtensions` | `.dsv,.moddsv,.server` | 面板中显示的文件扩展名 |
| `Performance` / `MaxParallelUploadCount` | `3` | 同时上传的存档数量上限，超出排队 |
| `Performance` / `MaxParallelDownloadCount` | `5` | 同时下载的存档数量上限，超出排队 |
| `Performance` / `ChunkThreshold(MB)` | `5` | **分片阈值**：不超过该大小的文件整块上传（只有 1 个分片），超过才按 `ChunkSize(MB)` 切分；`0` = 始终分片；上限 64（服务端单分片上限） |
| `Performance` / `ChunkSize(MB)` | `5` | 单个分片大小 |
| `Performance` / `MaxChunkParallelUploadCount` | `5` | 单文件并行分片数 |
| `Performance` / `AutoRefresh(s)` | `30` | 面板打开时的自动刷新间隔，`0` = 不自动刷新 |

## 游戏内面板

- **入口**：`F8`；安装 BepInEx Configuration Manager 后也可在 `F1` → `General` → `云存档同步面板` 中打开（入口使用自定义绘制器显示连接状态与传输计数）。
- **方向判定**：同时存在时按“文件大小 + 修改时间”判断；大小相同且时间在 2 秒容差内显示“已一致”，否则以较新的一方为主操作，另一方向仍可手动执行。
- **覆盖保护**：下载覆盖本地前自动备份到 `%LOCALAPPDATA%\DSPRemoteSaves\backup\<时间戳>\`。
- **取消**：分片上传与流式下载都响应取消；上传取消后服务端会话按 TTL 清理。
- **上传后对齐**：服务端以提交时间记录 mtime，插件上传成功后会把本地 mtime 对齐到云端，避免刷新后误判为“云端较新”。

## 测试

```bash
cd services/acc-rs && cargo test --workspace          # 国密互通向量（sm-crypto 生成）+ 单元测试
node tests/interop/smoke.mjs                           # 30 项协议冒烟（需 SMOKE_PASS 环境变量）
node tests/interop/verify-rust.mjs                     # Rust→JS 反向互通
dotnet run --project tests/csharp-interop -- e2e <BASE> <USER> <PASS>   # C# 端到端
```
