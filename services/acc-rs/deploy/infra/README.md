# DSP 本地基础设施（MongoDB + MinIO）

内网服务器 192.168.0.101 上的本地化基础设施，替代原先跑的 47.109.110.125 上的
`1Panel-mongodb-y7az` / `1Panel-minio-tbzH`。Redis 暂仍在外网。

## 目录约定

| 用途 | 路径 | 分区 |
| --- | --- | --- |
| 编排文件 / 程序 | `/media/aims/installed/dsp-infra` | `/dev/sda2` ext4 |
| MongoDB 数据 | `/media/aims/installed/mongo-data` | `/dev/sda2` ext4 |
| MinIO 数据 | `/media/aims/data/minio` | `/dev/sda1` NTFS |
| 备份临时目录 | `/media/aims/data/dsp-backup` | `/dev/sda1` NTFS |

`data` 盘是 NTFS（`fuseblk`）挂载，WiredTiger 在其上有 fsync / 稀疏文件语义风险，
所以 MongoDB 数据放在同一块机械硬盘的 ext4 分区。若要强制放 data 盘，
改 `docker-compose.yml` 里 mongo 的 volumes 并 `chown 999:999` 即可。

## 镜像来源（2026-11 实况）

- `mongo:8.3.13`：从 `docker.1panel.live/library/mongo:8.3.13` 拉取后 `docker tag`；
  该镜像源对大层会 `403`，遇到时重试或改用 `mongo:8.0`（同样需要下面的 rseq 变量）。
- `minio/minio:latest`：**本地构建**。MinIO 官方自 2025 年起停止发布社区版二进制与镜像
  下载（`dl.min.io/server/minio/...` 全部返回 410），改用国内官方镜像站
  `https://dl.minio.org.cn` 取二进制，再用 `image/Dockerfile`（alpine 基础）打包：

  ```bash
  cd /media/aims/installed/dsp-infra/image
  curl -sL -o minio https://dl.minio.org.cn/server/minio/release/linux-amd64/minio && chmod +x minio
  curl -sL -o mc    https://dl.minio.org.cn/client/mc/release/linux-amd64/mc    && chmod +x mc
  docker build -t minio/minio:latest .
  ```

## 已知坑

- **内核 6.19 ~ 7.0.13 + MongoDB ≥ 8.0 无法启动**（TCMalloc rseq 不兼容，SERVER-121912）。
  本机内核 `7.0.0-28-generic` 正好在区间内，compose 里必须保留
  `GLIBC_TUNABLES=glibc.pthread.rseq=1`，否则 mongod 启动即退出。
- 容器端口只绑 `127.0.0.1`；MinIO 控制台 `http://127.0.0.1:9001`，需要时走 SSH 隧道。
- `data` 盘为 NTFS，MinIO 与备份归档可用；MongoDB 不要放上去。

## 部署

```bash
cd /media/aims/installed/dsp-infra
cp .env.example .env      # 按需改密码
docker compose up -d
docker compose ps
```

容器加入已有的 `1panel-network`，别名 `mongo` / `minio`，`dsp-saves-app` 可直接用
`mongodb://mongo:27017`、`http://minio:9000` 访问。端口只绑 `127.0.0.1`，公网不暴露。

## 初始化 MinIO 桶与服务账号

```bash
docker run --rm --network 1panel-network --entrypoint sh minio/mc -c '
  mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" &&
  mc mb -p local/dsp-saves-backup &&
  mc admin user add local dsp-saves "$DSP_MINIO_SECRET" &&
  mc admin policy attach local readwrite --user dsp-saves
'
```

## 从旧库迁移

```bash
# 1) 旧库导出（在 dsp-saves-app 容器内，容器自带 mongodump）
docker exec dsp-saves-app mongodump \
  --uri="mongodb://mongo:<密码>@<PUBLIC_IP>:27017/?authSource=admin&directConnection=true" \
  --archive=/app/data/migrate/mongo.archive.gz --gzip --db=DSPCloudSaves

# 2) 导入本地库
docker exec dsp-saves-app mongorestore \
  --uri="mongodb://mongo:<密码>@mongo:27017/?authSource=admin" \
  --archive=/app/data/migrate/mongo.archive.gz --gzip --nsInclude='DSPCloudSaves.*'
```
