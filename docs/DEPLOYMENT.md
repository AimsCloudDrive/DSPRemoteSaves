# DSP 云存档 —— 自部署完整流程（前后端分离版）

本文档描述在「公网服务器 + 内网服务器」环境上的部署流程。所有凭据均以 `<占位符>` 表示。

**端口分工（本次改造后）**

| 端口 | 服务 | 说明 |
|---|---|---|
| 9999 | Caddy（`dsp-saves-web`） | Vue 前端静态站点 + `/dsp.saves/api/*` 反代到后端 |
| 9998 | Rust（`dsp-saves-app`） | 纯 API，容器内监听，宿主机只绑 `127.0.0.1` |

前端始终请求同源相对路径 `/dsp.saves/api`，不再需要 CORS；游戏模组的服务器地址填
`https://dsp.saves.nevermonarch.cn`（不带 API 路径）。

## 1. 架构总览

```
玩家（DSP 游戏 / 浏览器）
        │
        ▼
公网服务器 <PUBLIC_IP>:9999        ← FRP 服务端 (frps) 监听
        │  FRP 隧道（bindPort 60000）
        ▼
内网服务器 127.0.0.1:9999          ← Caddy 容器 dsp-saves-web
        │  ├─ 前端静态文件 /（Vue SPA，未知路径回退 index.html）
        │  └─ /dsp.saves/api/* 反代 → app:9998
        ▼
内网服务器 127.0.0.1:9998          ← Rust API 容器 dsp-saves-app
        │
        ├──▶ MongoDB      mongo:27017        （本地容器 dsp-mongo）
        ├──▶ Redis        <PUBLIC_IP>:6379   （仍复用公网 1Panel Redis）
        ├──▶ MinIO        minio:9000         （本地容器 dsp-minio，仅备份）
        └──▶ 本地磁盘     /media/aims/data/DSPCoudSaves
```

> 旧架构是 Rust 通过 `rust-embed` 同时提供前端和 API（单容器 9999）。现已拆成两个镜像：
> `dsp-saves-api:2.1.0`（Rust API）与 `dsp-saves-web:2.1.0`（Vue 构建产物 + Caddy）。
> 前端目录 `services/web` 已迁到与 `services/acc-rs` 同级，后端镜像不再依赖前端产物即可编译。

### 已确认的公网侧现状（2026-11-27 核查）

| 项 | 实际值 |
|---|---|
| SSH | `47.109.110.125:65535`，`root`，`~/.ssh/id_rsa` |
| Caddy 容器 | `1Panel-caddy-0Bjw`（`caddy:2.11.9`，host 网络，占用 80/443） |
| 站点 | `dsp.saves.nevermonarch.cn` → `127.0.0.1:9999`（frps 监听） |
| 证书 | Let's Encrypt，当前有效期至 2027-02-24，Caddy 自动续期 |
| 配置文件 | 宿主机 `/opt/1panel/apps/caddy/caddy/data/conf/Caddyfile`（挂载到容器 `/etc/caddy/Caddyfile`） |
| FRP | `1Panel-frps-bGew`，`bindPort=60000`，`9999/tcp` 已映射 |

**结论：公网 Caddy 不需要为本次拆分改动。** 它只认 `127.0.0.1:9999`，该端口背后的服务由
旧 Rust 单体变为新的 Caddy 容器即可；域名、HTTPS、证书、Header、日志保持原样。
需要在公网 Caddy 侧调整的唯一可选项是管理端 IP 白名单（见 5.3）：边缘 Caddy 能看到真实客户端 IP，
把限制加在这里才有效。

## 2. 前置要求

| 项 | 公网服务器 | 内网服务器 |
|---|---|---|
| 系统 | 任意 Linux（Debian 示例） | Ubuntu 24.04（192.168.0.101） |
| 必须 | Docker、1Panel、frps | Docker、frpc、1panel-network |
| 建议 | ≥2G 内存 | ≥4G 内存，构建镜像时限制并行任务 |

前端工具链（仅本地开发/验证需要，服务器不需要安装 Node）：

- Node：`^24.0.0`（本地实测 24.11.1）
- pnpm：`12.23.0`，已通过 `services/web/package.json` 的 `packageManager` 字段锁定
- Vite：`8.4.0`，`@vitejs/plugin-vue`：`6.0.11`

`package-lock.json` 与 `pnpm-lock.yaml` 均已同步；web 镜像内部使用 `node:24-alpine` + npm 构建，
因此服务器上只需 Docker，不需要 Node/pnpm。

内网已有基础设施：

- `dsp-mongo` / `dsp-minio`：compose 在 `/media/aims/installed/dsp-infra`，同 `1panel-network`，别名 `mongo` / `minio`。
- `dsp-minio` 数据放 `/media/aims/data/minio`；MongoDB 数据放 `/media/aims/installed/mongo-data`（ext4，勿放 NTFS 盘）。
- Redis 仍在公网 `47.109.110.125:6379`，带 `requirepass`。

## 3. 公网侧：FRP 服务端

`/opt/frp/frps.toml`（公网 Docker 容器 `1Panel-frps-bGew`，**基础设施，勿停**）：

```toml
bindAddr = "0.0.0.0"
bindPort = 60000

auth.method = "token"
auth.token = "<FRP_TOKEN>"

webServer.addr = "0.0.0.0"
webServer.port = 60001
webServer.user = "<DASHBOARD_USER>"
webServer.password = "<DASHBOARD_PASSWORD>"
```

容器端口映射保留：`60000/tcp`（frp 通道）、`60001/tcp`（dashboard，可选）、`9999/tcp`（业务入口）。
本次改造**不改变** FRP 的公网端口，只改变内网 9999 后面的服务：由 Rust 变成 Caddy。

## 4. 内网侧：构建镜像

### 4.1 目录规划

```
/opt/dsp-saves/acc-rs     # 后端源码（Dockerfile / crates / compose 模板）
/opt/dsp-saves/web        # 前端源码（Dockerfile / Caddyfile / package.json / src）
/opt/dsp-saves/app        # 生效配置：docker-compose.server.lan.yml / config.server.lan.toml / .env.server.lan
/opt/dsp-saves/data       # SM2 密钥环、JWT/服务密钥（挂载到容器 /app/data）
/media/aims/data/DSPCoudSaves   # 存档本体（挂载到容器 /app/saves）
/media/aims/data/dsp-backup     # 每日备份临时目录（挂载到容器 /app/backup）
/opt/frp/frpc_dsp.toml    # frpc 映射配置
```

compose 里的构建上下文是相对路径：`app → ../acc-rs`，`web → ../web`，
在仓库和上述服务器目录布局下都成立。

### 4.2 上传源码并构建（内网机器直接构建，推荐）

本地从 `services` 目录打包（排除不需要的大目录）：

```bash
cd services
tar -czf /tmp/dsp-src-2.1.0.tgz \
  --exclude=acc-rs/target --exclude=acc-rs/.dev \
  --exclude=web/node_modules --exclude=web/dist \
  --exclude='acc-rs/config.server*.toml' --exclude='acc-rs/.env*' \
  acc-rs web
scp -P 9922 /tmp/dsp-src-2.1.0.tgz aims@47.109.110.125:/tmp/
```

> SSH 走 `47.109.110.125:9922` → 内网机器 22，账号 `aims`，sudo 密码按现有约定。

内网机器上：

```bash
sudo mkdir -p /opt/dsp-saves/src.new
sudo tar -xzf /tmp/dsp-src-2.1.0.tgz -C /opt/dsp-saves/src.new
sudo cp -a /opt/dsp-saves/src.new/acc-rs /opt/dsp-saves/acc-rs
sudo cp -a /opt/dsp-saves/src.new/web /opt/dsp-saves/web

# 后端 API 镜像（构建上下文 acc-rs；--network=host 必需）
sudo docker build --network=host --build-arg CARGO_BUILD_JOBS=2 \
  -t dsp-saves-api:2.1.0 -f /opt/dsp-saves/acc-rs/Dockerfile /opt/dsp-saves/acc-rs

# 前端 + Caddy 镜像（构建上下文 web，内置 web/Caddyfile）
sudo docker build --network=host \
  -t dsp-saves-web:2.1.0 -f /opt/dsp-saves/web/Dockerfile /opt/dsp-saves/web
```

`--network=host` 必需（容器内 DNS 解析失败会卡在 apt/npm）；后端镜像基础层只能从
`docker.1panel.live` 拉取（daocloud 大层 403、1ms.run 卡死）。若本地缺基础镜像：

```bash
sudo docker pull docker.1panel.live/library/rust:1-bookworm
sudo docker tag docker.1panel.live/library/rust:1-bookworm rust:1-bookworm
sudo docker pull docker.1panel.live/library/debian:bookworm-slim
sudo docker tag docker.1panel.live/library/debian:bookworm-slim debian:bookworm-slim
sudo docker pull docker.1panel.live/library/caddy:2-alpine
sudo docker tag docker.1panel.live/library/caddy:2-alpine caddy:2-alpine
sudo docker pull docker.1panel.live/library/node:24-alpine
sudo docker tag docker.1panel.live/library/node:24-alpine node:24-alpine
```

本地构建机已用 Node 24.11.1 + pnpm 12.23.0 验证前端：
`pnpm install` 与 `pnpm run build` 均成功（Vite 8.4.0 转换 1708 个模块，约 2.2 秒），
`type-check` 与 `i18n:check`（271 个 key）也通过。构建产物不需要上传，服务器镜像会从源码重新构建。

## 5. 内网侧：配置与启动

### 5.1 `config.server.lan.toml`（要点）

```toml
[server]
bind = "0.0.0.0:9998"                       # 纯 API
base_path = "/dsp.saves/api"
public_url = "${SAVE_PUBLIC_URL:-http://127.0.0.1:9999}"  # 必须与浏览器地址同源
trusted_proxy_cidrs = ["127.0.0.1/32", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"]

[database]
uri = "mongodb://mongo:<密码>@mongo:27017/?authSource=admin&directConnection=true"
db = "DSPCloudSaves"

[redis]
url = "redis://:<密码>@<PUBLIC_IP>:6379/0"

[backup.minio]
endpoint = "http://minio:9000"
```

`public_url` 是登录 Origin 校验基准：公网 Caddy 已启用 HTTPS 域名，
因此 `.env.server.lan` 应设为 `SAVE_PUBLIC_URL=https://dsp.saves.nevermonarch.cn`、
`COOKIE_SECURE=true`。浏览器访问地址必须与这两个值完全一致；若临时用内网
`http://192.168.0.101:9999` 直接测试，需临时改回 `http://` 并设 `COOKIE_SECURE=false`。
游戏模组配置里的服务器地址同样改为 `https://dsp.saves.nevermonarch.cn`（不带 API 路径）。

### 5.2 `.env.server.lan`

```ini
SAVE_PUBLIC_URL=https://dsp.saves.nevermonarch.cn
COOKIE_SECURE=true
SM2_KEY_PASSPHRASE=<私钥口令，务必备份>
SMTP_USER=<邮箱>
SMTP_FROM=<邮箱>
SMTP_PASSWORD=<SMTP 授权码>
MINIO_ACCESS_KEY=dsp-saves
MINIO_SECRET_KEY=<MinIO 服务账号密钥>
BACKUP_BUCKET=dsp-saves-backup
```

### 5.3 `docker-compose.server.lan.yml`（关键片段）

```yaml
services:
  app:
    build: { context: ../acc-rs, dockerfile: Dockerfile }
    image: dsp-saves-api:2.1.0
    ports: ["127.0.0.1:9998:9998"]          # 只绑回环，防止绕过 Caddy
    volumes:
      - /media/aims/data/DSPCoudSaves:/app/saves
      - /opt/dsp-saves/data:/app/data
      - /media/aims/data/dsp-backup:/app/backup
      - ./config.server.lan.toml:/app/config.toml:ro
    healthcheck:
      test: ["CMD", "curl", "-fsS", "http://127.0.0.1:9998/healthz"]

  web:
    build: { context: ../web, dockerfile: Dockerfile }
    image: dsp-saves-web:2.1.0
    depends_on:
      app: { condition: service_healthy }
    ports: ["9999:9999"]                    # frpc 与内网浏览器都访问这里
    environment:
      ADMIN_ALLOW_CIDRS: "127.0.0.1/32 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16"
```

Caddy 行为（`web/Caddyfile`，已烘焙进 web 镜像）：

- `/dsp.saves/api/*` → `http://app:9998`（同源，无 CORS）。
- `/healthz`、`/readyz`、`/metrics` → 后端，便于运维探针。
- 其余路径 → `/srv` 静态文件，找不到则回退 `index.html`（Vue Router）。
- `/dsp.saves/api/admin/*` 默认仅内网/回环来源；**注意 FRP 场景下 `remote_ip` 是本机，
  该规则对公网请求形同虚设**。管理端仍有独立登录鉴权。
- 若需要真正按来源 IP 限制管理端，请在**公网 Caddy**（能看到真实客户端 IP）加规则：
  ```caddyfile
  @admin_blocked {
      path /dsp.saves/api/admin/*
      not remote_ip <你的内网/VPN CIDR>
  }
  respond @admin_blocked "Forbidden" 403
  ```
  写在 `reverse_proxy` 之前，或包在独立 `handle` 块中；改完 `caddy reload`。

### 5.4 启动与初始化

**过渡阶段（前端仍在改造，先只部署后端）**：用后端专用 compose，project/container 名与旧服务隔离，
不影响仍占用 9999 的旧容器：

```bash
sudo mkdir -p /opt/dsp-saves/{data,saves} /media/aims/data/dsp-backup
sudo cp /opt/dsp-saves/acc-rs/docker-compose.server.lan.api.yml /opt/dsp-saves/app/
sudo cp /opt/dsp-saves/acc-rs/config.server.lan.toml /opt/dsp-saves/app/
sudo cp /opt/dsp-saves/acc-rs/.env.server.lan /opt/dsp-saves/app/
cd /opt/dsp-saves/app

sudo docker compose -f docker-compose.server.lan.api.yml up -d --build
curl -s http://127.0.0.1:9998/healthz
```

该过渡 compose 只起 `dsp-saves-api` 容器（9998），调试期端口绑定 `0.0.0.0:9998`，
方便本地 Vite 开发服务器直连 `http://192.168.0.101:9998`（可用 `VITE_API_TARGET` 覆盖）。
公网 9999 仍由旧服务/FRP 负责；前端改造完成后再切换到下面的完整 compose，
并把 9998 收回 `127.0.0.1` 由 Caddy 反代。

**完整部署（前端就绪后）**：

```bash
cd /opt/dsp-saves/app
sudo cp /opt/dsp-saves/acc-rs/docker-compose.server.lan.yml .
sudo docker compose -f docker-compose.server.lan.yml up -d --build
sudo docker compose -f docker-compose.server.lan.yml exec app \
  acc-cli --config /app/config.toml admin create --username admin --password '<强密码>'
```

> `aims` 不在 docker 组，所有 compose/docker 命令必须 `sudo`。

### 5.5 frpc 映射（保持不变，仅目标服务变了）

`/opt/frp/frpc_dsp.toml`：

```toml
serverAddr = "<PUBLIC_IP>"
serverPort = 60000
auth.token = "<FRP_TOKEN>"

[[proxies]]
name = "dsp-saves-web"
type = "tcp"
localIP = "127.0.0.1"
localPort = 9999          # 现在指向 Caddy
remotePort = 9999
```

```bash
sudo systemctl restart frpc_dsp.service
journalctl -u frpc_dsp.service | tail    # 应出现 start proxy success
```

## 6. 验证清单

| 检查 | 命令 / 操作 | 期望 |
|---|---|---|
| API 健康 | `curl http://127.0.0.1:9998/healthz` | `{"status":"ok",...}` |
| API 就绪 | `curl http://127.0.0.1:9998/readyz` | mongo/redis 均 true |
| 前端首页 | `curl -I http://127.0.0.1:9999/` | 200，Content-Type text/html |
| SPA 回退 | `curl -I http://127.0.0.1:9999/users` | 200（回退 index.html） |
| API 反代 | `curl -s http://127.0.0.1:9999/dsp.saves/api/crypto/public-key` | JSON，`code:0` |
| 探针反代 | `curl -s http://127.0.0.1:9999/healthz` | JSON，`status:ok` |
| 公网域名 | `curl -sI https://dsp.saves.nevermonarch.cn/` | 200，HTTP/2，证书有效 |
| 域名 API | `curl -s https://dsp.saves.nevermonarch.cn/dsp.saves/api/crypto/public-key` | `code:0` |
| 模组联通 | BepInEx 配置服务器地址 `https://dsp.saves.nevermonarch.cn` | 上传/下载成功 |
| 邮件 | 注册页发送验证码 | 收到邮件 |
| 备份 | `sudo docker compose -f docker-compose.server.lan.yml exec app acc-cli --config /app/config.toml backup run` | MinIO 出现对象 |

## 7. 日常运维

```bash
cd /opt/dsp-saves/app
sudo docker compose -f docker-compose.server.lan.yml logs -f app
sudo docker compose -f docker-compose.server.lan.yml restart
sudo docker compose -f docker-compose.server.lan.yml ps

# 只更新前端（前端源码在 services/web；镜像内用 node:24-alpine + npm 构建）
sudo docker build --network=host -t dsp-saves-web:2.1.1 -f /opt/dsp-saves/web/Dockerfile /opt/dsp-saves/web
# 改 compose 的 web.image 后 up -d

# 只更新后端（后端源码在 services/acc-rs）
sudo docker build --network=host --build-arg CARGO_BUILD_JOBS=2 \
  -t dsp-saves-api:2.1.1 -f /opt/dsp-saves/acc-rs/Dockerfile /opt/dsp-saves/acc-rs
# 改 compose 的 app.image 后 up -d

sudo docker compose -f docker-compose.server.lan.yml exec app \
  acc-cli --config /app/config.toml backup run
sudo docker compose -f docker-compose.server.lan.yml exec app \
  acc-cli --config /app/config.toml key rotate
```

回滚：FRP 入口仍是 9999，切回旧 compose/镜像即可；建议保留旧 `dsp-saves:2.0.5` 镜像和旧 compose 备份。
注意旧镜像是前后端一体（单容器 9999），回滚时 9998 不会有服务，frpc 配置无需改。

## 8. 安全清单

- [ ] `config.server*.toml`、`.env.server*` 不提交 git；服务器文件权限 600。
- [ ] app 的 9998 只绑 `127.0.0.1`；公网只暴露 Caddy 的 9999。
- [ ] `public_url` = `https://dsp.saves.nevermonarch.cn`（与浏览器地址完全一致），`COOKIE_SECURE=true`。
- [ ] SM2 私钥口令与 `/opt/dsp-saves/data` 一并离线备份。
- [ ] 管理端公网可达性按上文 FRP caveat 评估；必要时使用独立隧道。
- [ ] 定期验证 MinIO 备份可恢复。
