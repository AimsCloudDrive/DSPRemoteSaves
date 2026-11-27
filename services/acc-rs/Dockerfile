# ---- 1) 构建后端（纯 API，不再内嵌前端）----
FROM rust:1-bookworm AS build
WORKDIR /src
# 小内存服务器用 --build-arg CARGO_BUILD_JOBS=1 限制并行编译，避免 OOM
ARG CARGO_BUILD_JOBS=2
ENV CARGO_BUILD_JOBS=${CARGO_BUILD_JOBS}
# crates.io 走 USTC 镜像
RUN mkdir -p /usr/local/cargo \
    && printf '[source.crates-io]\nreplace-with = "ustc"\n\n[source.ustc]\nregistry = "sparse+https://mirrors.ustc.edu.cn/crates.io-index/"\n' \
    > /usr/local/cargo/config.toml
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
RUN cargo build --release -p acc-server -p acc-cli

# ---- 2) 运行镜像 ----
FROM debian:bookworm-slim

# tar/zstd 用于存档归档；mongodb-database-tools 提供 mongodump/mongorestore
RUN sed -i 's|deb.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list.d/debian.sources 2>/dev/null \
    || sed -i 's|deb.debian.org|mirrors.aliyun.com|g' /etc/apt/sources.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates tzdata zstd tar curl gnupg \
    && curl -fsSL https://www.mongodb.org/static/pgp/server-7.0.asc \
       | gpg --dearmor -o /usr/share/keyrings/mongodb-server.gpg \
    && echo "deb [signed-by=/usr/share/keyrings/mongodb-server.gpg] https://repo.mongodb.org/apt/debian bookworm/mongodb-org/7.0 main" \
       > /etc/apt/sources.list.d/mongodb.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends mongodb-database-tools \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=build /src/target/release/acc-server /usr/local/bin/acc-server
COPY --from=build /src/target/release/acc-cli /usr/local/bin/acc-cli
COPY config.example.toml /app/config.toml

ENV TZ=Asia/Shanghai
# 后端仅提供 API；前端由 dsp-saves-web（Caddy:9999）托管
EXPOSE 9998
ENTRYPOINT ["acc-server", "--config", "/app/config.toml"]
