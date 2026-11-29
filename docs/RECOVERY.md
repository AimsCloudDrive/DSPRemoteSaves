# DSP 云存档 —— 从备份恢复系统手册

适用范围：当前生产环境（内网 `192.168.0.101`，前后端分离版：`dsp-saves-web`（9999） → `dsp-saves-app`（9998））。
部署流程见 [`DEPLOYMENT.md`](DEPLOYMENT.md)，本手册只讲「出事后怎么回来」。

> **约定**
> - 除特别说明，所有命令都在**内网服务器** `192.168.0.101` 上执行（SSH：`ssh -p 9922 aims@47.109.110.125`）。
> - 文中 `<...>` 是占位符，**不要照抄**：`database.uri` 从 `/opt/dsp-saves/app/config.server.lan.toml` 的 `[database].uri` 取；MinIO/口令从 `/media/aims/installed/dsp-infra/.env` 和 `/opt/dsp-saves/app/.env.server.lan` 取。
> - 凭据文件不要提交 git，不要贴进工单/聊天。查看时用 `sed` 屏蔽值（见 2.3）。
> - 生产生效配置以服务器 `/opt/dsp-saves/app` 下的文件为准；仓库模板仅作参考。

---

## 0. 先判断你遇到的哪种情况

| 症状 / 目标 | 该看哪一节 |
|---|---|
| 服务端数据被误删/误改，要把**整个系统**回滚到某一天 | [第 2、3 节](#2-恢复前检查清单) |
| `acc-cli` 起不来 / 想完全手工执行恢复 | [第 4 节](#4-手工恢复cli-不可用时) |
| 磁盘/整机损坏，容器、配置、密钥都没了 | [第 5 节](#5-整机磁盘故障先重建底座) |
| 只想找回**某一个存档**或某个历史版本 | [第 6 节](#6-只恢复单个存档版本用户级) |
| 升级后服务起不来，但数据没坏（只需换镜像） | `DEPLOYMENT.md` 第 7 节「回滚」——**不要**走本手册的数据恢复 |

**最重要的一句话**：每天 03:00 的自动备份只覆盖 MongoDB dump 和存档目录，**不含 SM2 私钥、JWT/服务密钥**。如果 `/opt/dsp-saves/data` 丢了，即使 MinIO 备份完好，历史存档也解不开。因此恢复密钥必须早于启动服务。

---

## 1. 备份里到底有什么

| 内容 | 位置 / 对象名 | 来源 | 是否自动 |
|---|---|---|---|
| MongoDB 全库 dump（users / sessions / upload_sessions / saves / save_versions / email_codes / audit_logs / settings） | MinIO 桶 `dsp-saves-backup` 对象 `mongo/YYYY-MM-DD.archive.gz` | `mongodump --gzip --archive` | 是，每日 03:00（容器 `TZ=Asia/Shanghai`） |
| 存档目录整包（当前文件 + `temp/` + `users/*/.versions/`） | 同桶对象 `saves/YYYY-MM-DD.tar.zst`（zstd 失败时回退 `saves/YYYY-MM-DD.tar.gz`） | `tar -C /app -cf ... saves` | 是，同上 |
| SM2 私钥环、JWT 密钥、服务端密钥 | `/opt/dsp-saves/data/{keys,jwt.secret,server.secret}` + `.env.server.lan` 里的 `SM2_KEY_PASSPHRASE` | 人工离线冷备 | **否** |
| 生效配置（compose / toml / env） | `/opt/dsp-saves/app/` | 人工离线冷备 | **否** |
| 公网 Caddy 配置、FRP 配置 | 公网 `/opt/1panel/apps/caddy/caddy/data/conf/Caddyfile`、公网 `/opt/frp/frps.toml`、内网 `/opt/frp/frpc_dsp.toml` | 人工离线冷备 | **否** |
| Redis（限流、验证码、锁、缓存） | 公网 `1Panel-redis-dlRD` | 不备份 | — |

**必须记住的四条限制**

1. 保留 30 天；`prune()` 按对象名前 10 个字符 `YYYY-MM-DD` 比较，清理失败只告警。
2. **同一天重复备份会覆盖当天的同名对象**。要做恢复前的“现状快照”，请用 3.1 的独立目录，不要直接 `backup run` 覆盖候选备份。
3. `backup.encrypt` 是**未实现**的预留开关，归档本身不加密；不要误以为有第二层保护。
4. MongoDB 和 MinIO 都在同一台/同一故障域。MinIO 数据没了，自动备份也就没了——离线副本是最后一道防线。

恢复语义：`mongorestore --drop` 只 drop 归档里**存在的集合**；`tar -xf` 只覆盖/新增文件，**不会删除**当前多出来的存档文件。也就是说恢复不是“整盘还原”，恢复后要核对孤儿文件（见 3.7）。

---

## 2. 恢复前检查清单

### 2.1 确定目标日期 D 与服务窗口

- 记下要回滚到的日期 `D`（格式 `YYYY-MM-DD`，例如 `2026-11-28`）。**D 日 03:00 之后的写入都会丢失**，提前告知用户。
- 预留磁盘：`df -h /media/aims/data /media/aims/installed`。解包存档 + 下载临时文件至少需要“当前存档体积 + 余量”。

### 2.2 确认 MinIO 里确实有 D 日的一对对象

```bash
set -a
. /media/aims/installed/dsp-infra/.env
set +a

docker run --rm --network 1panel-network \
  -e MINIO_ROOT_USER -e MINIO_ROOT_PASSWORD \
  --entrypoint sh minio/mc -c '
    mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" && \
    echo "== mongo ==" && mc ls --recursive local/dsp-saves-backup/mongo/ && \
    echo "== saves ==" && mc ls --recursive local/dsp-saves-backup/saves/
  '
```

期望同时存在 `mongo/D.archive.gz` 和 `saves/D.tar.zst`（或 `saves/D.tar.gz`）。若缺任何一个，换一个日期，或先把离线副本 `mc cp` 回桶里（见第 5 节）。

### 2.3 确认密钥与离线冷备在场（**别跳过**）

```bash
sudo ls -l /opt/dsp-saves/data
sudo ls -l /opt/dsp-saves/data/keys
grep -E '^(SM2_KEY_PASSPHRASE|MINIO_ACCESS_KEY|MINIO_SECRET_KEY|BACKUP_BUCKET|SAVE_PUBLIC_URL|COOKIE_SECURE)=' \
  /opt/dsp-saves/app/.env.server.lan | sed 's/=.*/=<已设置>/'
```

`keys/` 里应有私钥文件，`jwt.secret` / `server.secret` 应存在，`SM2_KEY_PASSPHRASE` 应与冷备记录一致。

> ⚠️ **在密钥恢复到位之前，不要启动 `dsp-saves-app`，也不要执行任何 `acc-cli` 命令。**
> 服务启动时会调用 `KeyRing::load_or_create` / `load_or_create_secret`；目录为空会**静默生成新密钥**。一旦生成新密钥，用旧密钥加密的历史存档将永久无法解密。

### 2.4 如果服务还能启动，先记录当前状态

```bash
curl -fsS http://127.0.0.1:9998/readyz | jq '{status,mongo,redis,keyId,backup}'
sudo docker exec dsp-saves-app acc-cli --config /app/config.toml key info
```

记下 `keyId`（当前生产应为 `32bb8115fcb147c0`；如已轮换，以轮换记录为准）和用户数/存档数，供恢复后比对。

### 2.5 确认编排和镜像

```bash
cd /opt/dsp-saves/app
sudo docker compose -f docker-compose.server.lan.yml ps
sudo docker compose -f docker-compose.server.lan.yml images
```

确认 `dsp-saves-app` / `dsp-saves-web` 的镜像 tag 与 compose 中一致；如果版本不对，先按 `DEPLOYMENT.md` 第 4 节构建/换回正确 tag。

---

## 3. 标准恢复流程（整库回滚到 D 日）

### 3.1 现场快照（服务仍在运行时做，best-effort）

这是防止“恢复错日期/恢复过程出错”的兜底，**不是**一致性备份，但能救急：

```bash
STAMP=$(date +%Y%m%d-%H%M%S)
SNAP=/media/aims/data/dsp-backup/pre-restore-$STAMP
sudo mkdir -p "$SNAP"

# 存档目录整份拷贝（在宿主机上，路径即容器内 /app/saves）
sudo cp -a /media/aims/data/DSPCoudSaves "$SNAP/saves"

# 当前 Mongo 快照：把 config.server.lan.toml 的 [database].uri 填进 <database.uri>
sudo docker compose -f /opt/dsp-saves/app/docker-compose.server.lan.yml exec app \
  mongodump --uri='<database.uri>' \
  --archive="/app/backup/pre-restore-$STAMP/mongo.archive.gz" \
  --gzip --db=DSPCloudSaves
```

确认 `$SNAP` 下同时有 `saves/` 和 `mongo.archive.gz` 再继续。磁盘不足时可跳过快照，但风险自负。

### 3.2 停服（只停业务容器）

```bash
cd /opt/dsp-saves/app
sudo docker compose -f docker-compose.server.lan.yml stop web app
sudo docker compose -f docker-compose.server.lan.yml ps
```

- **不要停** `dsp-mongo` / `dsp-minio`：恢复过程需要它们。
- **不要停** 公网 frps 容器、内网 `frpc_dsp.service`、公网 Caddy：它们是入口基础设施，停了会影响其他服务。
- 此时外部访问 9999 会失败，属正常。

### 3.3 密钥缺口的处置

若 2.3 发现 `keys/` 或 secret 文件缺失，**现在**就从离线冷备恢复，并确认口令一致：

```bash
sudo cp -a <离线冷备目录>/data/. /opt/dsp-saves/data/
sudo chmod 600 /opt/dsp-saves/data/jwt.secret /opt/dsp-saves/data/server.secret
sudo chmod -R go-rwx /opt/dsp-saves/data/keys
```

恢复完再核对 `SM2_KEY_PASSPHRASE`；不匹配会导致旧私钥解不开。整机丢失场景见第 5 节。

### 3.4 执行恢复（推荐：一次性 CLI 容器）

不能对已经 `stop` 的 `app` 容器 `docker exec`，所以用 `docker compose run` 临时起一个**复用同样配置/挂载/网络**的容器来跑 `acc-cli`：

```bash
cd /opt/dsp-saves/app

# 先看一眼 CLI 给出的步骤提示（只打印，不改数据）
sudo docker compose -f docker-compose.server.lan.yml run --rm --no-deps --entrypoint acc-cli app \
  --config /app/config.toml backup hint --date D

# 真正恢复
sudo docker compose -f docker-compose.server.lan.yml run --rm --no-deps --entrypoint acc-cli app \
  --config /app/config.toml backup restore --date D
```

把 `D` 换成实际日期，例如 `2026-11-28`。正常输出依次是：

1. `下载 mongo/D.archive.gz ...` / `下载 saves/D.tar.zst ...`
2. `恢复 MongoDB（--drop）...`
3. `解包存档到 /app/saves ...`
4. `恢复完成。请重启 acc-server，并核对用户/版本/文件。`

说明：

- 下载物留在宿主机 `/media/aims/data/dsp-backup/restore/`（容器内 `/app/backup/restore/`），CLI 不清理；确认恢复成功后再删除。
- CLI 实际把 tar 解到 `/app/saves` 的**父目录 `/app`**（归档里带 `saves/` 这一层）。`hint` 打印的 `tar -C` 文案与此不同，**以 CLI 自动执行为准**，不要照着文案手工改路径。
- 若报 `未找到 D 的 Mongo 备份` / `未找到 D 的存档备份`，回到 2.2 核对对象名；若报 `MinIO 凭据未配置`，检查 `.env.server.lan` 是否被 compose 正常加载。

### 3.5 启动服务

```bash
cd /opt/dsp-saves/app
sudo docker compose -f docker-compose.server.lan.yml up -d
sudo docker compose -f docker-compose.server.lan.yml ps
```

### 3.6 验证（逐项确认，缺一不可）

```bash
# 1) API 就绪：status=ok，mongo=true，redis=true，keyId 与恢复前一致
curl -fsS http://127.0.0.1:9998/readyz | jq '{status,mongo,redis,redisEnabled,keyId,disk}'

# 2) 前端 + 反代
curl -fsS -o /dev/null -w 'web: %{http_code}\n' http://127.0.0.1:9999/
curl -fsS http://127.0.0.1:9999/healthz | jq .
curl -fsS https://dsp.saves.nevermonarch.cn/dsp.saves/api/crypto/public-key | jq '.code'   # 期望 0

# 3) 用户与密钥
sudo docker compose -f /opt/dsp-saves/app/docker-compose.server.lan.yml exec app \
  acc-cli --config /app/config.toml users --limit 5
sudo docker compose -f /opt/dsp-saves/app/docker-compose.server.lan.yml exec app \
  acc-cli --config /app/config.toml key info
```

然后做**业务层**验证（技术探针通过 ≠ 数据可用）：

- [ ] 管理端能登录，用户数量与 2.4 记录一致；
- [ ] 抽查 2~3 个用户：存档列表、版本数与预期一致；
- [ ] 用**游戏模组**实际下载一个存档并打开，确认 SM2/SM4 解密正常（这是密钥是否正确的最终判据）；
- [ ] 检查 `save_versions` 版本链没有断裂；
- [ ] 检查 `/media/aims/data/DSPCoudSaves/users` 下的卷与 Mongo 记录对得上。

> 刚重启后 `readyz` 里的 `backup.lastOkAt` 为空是正常的：备份状态只存在进程内存里，下一次 03:00 成功后才会有值。不要据此判断备份坏了。

### 3.7 恢复后处理

1. 通知用户：D 日之后的云端上传已回滚，需重新上传本地存档。
2. 清理当前多出来、但备份中不存在的存档文件（恢复不会自动删）：先与用户确认后，再删除或移到隔离目录。
3. 若发现配额/已用空间异常，可对账修正（会写库）：
   ```bash
   sudo docker compose -f /opt/dsp-saves/app/docker-compose.server.lan.yml exec app \
     acc-cli --config /app/config.toml reconcile
   ```
4. 一切确认无误后，再执行一次 `backup run` 生成恢复后的新基线。注意：**这会覆盖当天同名对象**，先确认 3.1 的现场快照已留存。
   ```bash
   sudo docker compose -f /opt/dsp-saves/app/docker-compose.server.lan.yml exec app \
     acc-cli --config /app/config.toml backup run
   ```
5. 记录本次事件：选择的 D、执行人、耗时、验证结果、发现的问题，补进运维记录。

---

## 4. 手工恢复（CLI 不可用时）

CLI 的 `restore` 只是「下载两个对象 → `mongorestore --drop` → `tar -xf`」的封装。任一步失败，可手工执行同样动作。

**第 1 步：下载对象到宿主机备份临时目录**

```bash
set -a
. /media/aims/installed/dsp-infra/.env
set +a

sudo mkdir -p /media/aims/data/dsp-backup/restore
docker run --rm --network 1panel-network \
  -v /media/aims/data/dsp-backup/restore:/backup \
  -e MINIO_ROOT_USER -e MINIO_ROOT_PASSWORD \
  --entrypoint sh minio/mc -c '
    mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" &&
    mc cp local/dsp-saves-backup/mongo/D.archive.gz /backup/mongo.archive.gz &&
    mc cp local/dsp-saves-backup/saves/D.tar.zst /backup/saves.tar.zst
  '
```

若对象后缀是 `.tar.gz`，把第二条 `mc cp` 的目标相应改成 `saves.tar.gz`。

**第 2 步：确认已按 3.2 停服、按 3.3 恢复密钥，然后导入**

```bash
cd /opt/dsp-saves/app
sudo docker compose -f docker-compose.server.lan.yml run --rm --no-deps --entrypoint sh app -c '
  set -e
  mongorestore --uri="<database.uri>" \
    --archive=/app/backup/restore/mongo.archive.gz --gzip --drop
  tar --zstd -xf /app/backup/restore/saves.tar.zst -C /app
'
```

- `.tar.gz` 备份把最后一行换成 `tar -zxf /app/backup/restore/saves.tar.gz -C /app`。
- `-C /app` 不能写成 `-C /app/saves`：归档内自带 `saves/` 这一层。
- 导入完成后按 3.5 启服、按 3.6 验证。

---

## 5. 整机 / 磁盘故障：先重建底座

当机器或磁盘整体损坏时，按此顺序恢复；底座没起来之前不要谈数据恢复。

### 5.1 先找齐离线材料

- `/opt/dsp-saves/app`：`docker-compose.server.lan.yml`、`config.server.lan.toml`、`.env.server.lan`
- `/opt/dsp-saves/data`：`keys/`、`jwt.secret`、`server.secret`（以及口令记录）
- MinIO 数据 `/media/aims/data/minio` 的离线副本，或至少 `dsp-saves-backup` 桶里那两个备份对象
- `/opt/frp/frpc_dsp.toml`（内网）、公网 `/opt/frp/frps.toml` 与 Caddyfile
- `dsp-saves-api` / `dsp-saves-web` 镜像（或构建源码：`/opt/dsp-saves/acc-rs`、`/opt/dsp-saves/web`）

### 5.2 恢复基础设施

```bash
# 1) 确认 1panel-network 存在（1Panel 创建）
docker network inspect 1panel-network >/dev/null && echo network-ok

# 2) 先把 MinIO 数据从离线副本恢复到 /media/aims/data/minio（若磁盘已换）
#    然后用 infra 编排启动；mongo 数据必须在 ext4 分区（/media/aims/installed/mongo-data）
cd /media/aims/installed/dsp-infra
sudo cp -a <离线冷备目录>/dsp-infra/.env .env    # 优先从冷备恢复
# 没有冷备时：sudo cp .env.example .env，再手工填回 MONGO/MINIO 凭据
docker compose up -d
docker compose ps
```

基础设施注意事项（详见 `services/acc-rs/deploy/infra/README.md`）：

- MongoDB 必须保留 `GLIBC_TUNABLES=glibc.pthread.rseq=1`，否则内核 6.19~7.0.13 上启动即退出。
- `minio/minio:latest` 是本地构建的镜像，官方已停发社区版二进制；镜像丢失时按 infra README 从 `dl.minio.org.cn` 重新构建。
- 若 MinIO 是空桶，先把离线备份对象传回：
  ```bash
  set -a; . /media/aims/installed/dsp-infra/.env; set +a
  docker run --rm --network 1panel-network \
    -v <离线备份目录>:/restore -e MINIO_ROOT_USER -e MINIO_ROOT_PASSWORD \
    --entrypoint sh minio/mc -c '
      mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" &&
      mc mb -p local/dsp-saves-backup &&
      mc cp --recursive /restore/ local/dsp-saves-backup/
    '
  ```
  服务账号需与 `.env.server.lan` 的 `MINIO_ACCESS_KEY/SECRET_KEY` 一致（初始化方式见 infra README「初始化 MinIO 桶与服务账号」）。

### 5.3 恢复密钥与配置（**先于首次启动 app**）

```bash
sudo mkdir -p /opt/dsp-saves/{app,data}
sudo cp -a <离线冷备>/app/. /opt/dsp-saves/app/
sudo cp -a <离线冷备>/data/. /opt/dsp-saves/data/
sudo chmod 600 /opt/dsp-saves/app/config.server.lan.toml /opt/dsp-saves/app/.env.server.lan
sudo chmod -R go-rwx /opt/dsp-saves/data
```

核对 `SAVE_PUBLIC_URL=https://dsp.saves.nevermonarch.cn`、`COOKIE_SECURE=true`，否则浏览器无法登录。

### 5.4 恢复镜像与网络入口

```bash
# 镜像：优先 docker load 冷备镜像；没有则按 DEPLOYMENT.md 第 4 节内网构建
sudo docker images | grep -E 'dsp-saves-(api|web)'

# 启动业务容器
cd /opt/dsp-saves/app
sudo docker compose -f docker-compose.server.lan.yml up -d

# 内网 FRP 客户端（systemd 自启）
sudo systemctl restart frpc_dsp.service
journalctl -u frpc_dsp.service | tail    # 应出现 start proxy success
```

公网侧 frps 容器 `1Panel-frps-bGew` 与 Caddy 容器 `1Panel-caddy-0Bjw` 不应因本次恢复改动；若公网机器也重建了，按 `DEPLOYMENT.md` 第 1、3 节恢复其配置。

### 5.5 恢复数据

底座、密钥、配置、镜像都就绪后，回到 [第 2 节](#2-恢复前检查清单) 重新做检查，再按 [第 3 节](#3-标准恢复流程整库回滚到-d-日) 执行数据恢复。**不要在密钥恢复前启动 app**。

---

## 6. 只恢复单个存档 / 版本（用户级）

这类情况**不需要**动服务端整库。

### 6.1 服务端版本链回退

网页用户门户 →「我的存档」→ 选择存档 →「版本历史」→ 目标版本「回退」。
管理端也可以对指定用户存档回退：`POST /dsp.saves/api/admin/users/{id}/saves/{name}/versions/{vid}/rollback`。
需要拿到历史文件本身时，在用户门户用版本行的下载按钮（`GET /dsp.saves/api/user/saves/{name}/versions/{vid}/download`）。

### 6.2 玩家本地存档被覆盖

插件在下载覆盖前会自动把原文件复制到：

```
%LOCALAPPDATA%\DSPRemoteSaves\backup\yyyyMMdd-HHmmss\<原文件名>
```

找到对应时间戳目录，把文件复制回游戏存档目录即可。

### 6.3 从云端重新下载到本机

游戏内按 `F8` 打开同步面板 → 筛选「待下载」→ 点击行内「← 下载」。插件会先写 `<目标>.remote.tmp`、校验长度，覆盖前自动备份，成功后把本地 mtime 对齐云端时间。2.2.0 起没有启动/退出自动同步，必须手动触发。

---

## 7. 常见故障排查

| 现象 | 原因 / 处理 |
|---|---|
| `未找到 D 的 Mongo 备份` / `未找到 D 的存档备份` | 对象名日期不匹配；用 2.2 的 `mc ls` 核对，注意同日可能只有 `.tar.gz` |
| `MinIO 凭据未配置` | `.env.server.lan` 的 `MINIO_ACCESS_KEY/SECRET_KEY` 为空或未加载；确认从 compose 所在目录执行 |
| `mongorestore 失败` | `dsp-mongo` 未运行、URI/密码错误、磁盘满；`docker logs dsp-mongo` 与 `docker compose ps` 排查 |
| `tar 解包失败` | 归档后缀判断错（zstd/gzip）；`-C` 用错目录；宿主机 `/media/aims/data` 空间不足 |
| 恢复后登录不上 / 会话全部失效 | `jwt.secret` / `server.secret` 未恢复，或 `SM2_KEY_PASSPHRASE` 与冷备不一致 |
| 模组下载后存档打不开（解密失败） | `data/keys` 未恢复或期间生成了新 key；比对 `keyId`，必要时按 3.3 从冷备重来 |
| 页面 502 / 9999 无响应 | `web` 未启动或 `app` 未 healthy；看 `docker compose ps` 与 `logs -f app` |
| 存档列表为空但 Mongo 有数据 | 检查 `config.server.lan.toml` 的 `db = "DSPCloudSaves"`；确认导入的是同一个库 |
| 配额 / 已用空间不对 | 恢复后执行 `acc-cli reconcile`（注意会写库） |
| 恢复后备份状态 `lastOkAt` 为空 | 正常：状态只在进程内存，下一次 03:00 成功后恢复显示 |

---

## 8. 恢复演练建议

仓库目前**没有**自动恢复演练脚本，灾备能力存在「同故障域、无演练」的缺口。建议每季度做一次：

1. 用一台独立测试机（或隔离的 compose 项目）按 `DEPLOYMENT.md` 起空环境；
2. 用 2.2 的方式从 MinIO 下载最近一次成功备份；
3. 在测试机执行 `acc-cli --config <测试配置.toml> backup restore --date D`（配置指向测试 Mongo / 测试存档目录）；
4. 核对用户数、存档数、抽样下载解密；记录耗时和异常；
5. 演练结果与问题写回运维记录，并更新本手册。

**永远不要在未确认备份对象完整、密钥在场的情况下，直接对生产执行恢复。**
