# ── Build stage ──────────────────────────────────────────────────────
FROM golang:1.25-bookworm AS builder

# liboqs is NOT packaged in Debian bookworm (only in sid/trixie),
# so there is no liboqs-dev / liboqs0 to apt-install. Build from source.
# See https://github.com/open-quantum-safe/liboqs-go/blob/main/Dockerfile
RUN apt-get update && apt-get install -y --no-install-recommends \
    git cmake ninja-build gcc build-essential libssl-dev pkg-config ca-certificates \
    && rm -rf /var/lib/apt/lists/*

RUN git clone --depth 1 --branch main https://github.com/open-quantum-safe/liboqs /tmp/liboqs \
    && cmake -S /tmp/liboqs -B /tmp/liboqs/build -GNinja \
        -DBUILD_SHARED_LIBS=ON \
        -DOQS_BUILD_ONLY_LIB=ON \
        -DOQS_DIST_BUILD=ON \
    && cmake --build /tmp/liboqs/build --parallel \
    && cmake --install /tmp/liboqs/build \
    && ldconfig \
    && rm -rf /tmp/liboqs

ENV LD_LIBRARY_PATH=/usr/local/lib

WORKDIR /app

# Cache dependencies
COPY go.mod go.sum ./
RUN go mod download

# Copy source
COPY . .

# liboqs-go ships its own pkg-config file (liboqs-go.pc) inside the Go module
# cache (.config/), so expose it before the cgo build.
# Build
RUN OQSGO_DIR="$(go env GOMODCACHE)/$(go list -m -f '{{.Path}}@{{.Version}}' github.com/open-quantum-safe/liboqs-go)" \
    && echo "liboqs-go module at $OQSGO_DIR" \
    && ls "$OQSGO_DIR/.config" \
    && PKG_CONFIG_PATH="$OQSGO_DIR/.config:$OQSGO_DIR/.config-static:$PKG_CONFIG_PATH" \
       CGO_ENABLED=1 go build -ldflags "-w -s" -o /app/bin/main ./cmd/app/main.go

# ── Runtime stage ────────────────────────────────────────────────────
FROM debian:bookworm-slim

# Runtime deps: libssl3 for liboqs, curl for compose healthcheck.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libssl3 \
    curl \
    && rm -rf /var/lib/apt/lists/*

# liboqs shared lib built in the builder stage (no bookworm package exists).
COPY --from=builder /usr/local/lib/liboqs.so* /usr/local/lib/
RUN ldconfig

ENV LD_LIBRARY_PATH=/usr/local/lib

WORKDIR /app

COPY --from=builder /app/bin/main .
# Fallback .env so the binary's mandatory ./.env check doesn't fatal when
# the compose volume mount is absent. At runtime compose overlays the real
# seeded file via `./apps/oracle/.env:/app/.env` (see docker-compose.yml).
COPY .env.example .env

EXPOSE 9000

CMD ["./main"]
