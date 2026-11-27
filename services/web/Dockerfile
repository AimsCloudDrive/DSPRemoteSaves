# 构建上下文：services/web（本目录），与 acc-rs 完全独立
# ---- 1) 构建 Vue 前端 ----
# Node 24 LTS（Vite 8 要求 ^20.19.0 || >=22.12.0，24 满足）
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
# 国内环境使用 npmmirror，避免构建卡在外网
RUN npm config set registry https://registry.npmmirror.com \
    && (npm ci --no-audit --no-fund || npm install --no-audit --no-fund)
COPY . .
RUN npm run build

# ---- 2) Caddy 托管静态站点，并把 API 反代到后端 ----
FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
EXPOSE 9999
