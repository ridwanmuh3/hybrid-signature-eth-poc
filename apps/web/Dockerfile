# ── Build stage ──────────────────────────────────────────────────────
FROM node:26-alpine AS builder

RUN npm install -g pnpm@12.31.0

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# esbuild's postinstall (native-binary installer, required by vite build) is
# allow-listed via `allowBuilds` in pnpm-workspace.yaml — without that file
# pnpm ≥10 aborts with ERR_PNPM_IGNORED_BUILDS.
RUN pnpm install --frozen-lockfile

COPY . .

# Build args injected from docker-compose
ARG VITE_ORACLE_URL=http://localhost:9000
ARG VITE_CONTRACT_ADDRESS=
ARG VITE_ETHEREUM_RPC_URL=http://localhost:8540
ARG VITE_SEPOLIA_RPC_URL=

ENV VITE_ORACLE_URL=${VITE_ORACLE_URL}
ENV VITE_CONTRACT_ADDRESS=${VITE_CONTRACT_ADDRESS}
ENV VITE_ETHEREUM_RPC_URL=${VITE_ETHEREUM_RPC_URL}
ENV VITE_SEPOLIA_RPC_URL=${VITE_SEPOLIA_RPC_URL}

RUN pnpm build

# ── Dev stage ────────────────────────────────────────────────────────
# Vite dev server with HMR for local development (port 5173).
# Selected via `target: dev` in docker-compose.yml.
FROM node:26-alpine AS dev

RUN npm install -g pnpm@12.31.0

WORKDIR /app

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

COPY . .

EXPOSE 5173

# --host 0.0.0.0 is required: without it vite listens on localhost only
# and is unreachable from outside the container.
CMD ["pnpm", "dev", "--host", "0.0.0.0", "--port", "5173"]

# ── Runtime stage ────────────────────────────────────────────────────
FROM nginx:alpine

COPY --from=builder /app/dist /usr/share/nginx/html

# SPA fallback: serve index.html for all routes
RUN printf 'server {\n\
    listen 80;\n\
    root /usr/share/nginx/html;\n\
    index index.html;\n\
    location / {\n\
        try_files $uri $uri/ /index.html;\n\
    }\n\
}\n' > /etc/nginx/conf.d/default.conf

EXPOSE 80
