# ── Build stage ──────────────────────────────────────────────────────
FROM golang:1.27-alpine AS builder

RUN apk add --no-cache \
    git cmake ninja build-base linux-headers openssl-dev pkgconf

RUN git clone --depth 1 --branch 0.17.0 https://github.com/open-quantum-safe/liboqs /tmp/liboqs \
    && cmake -S /tmp/liboqs -B /tmp/liboqs/build -GNinja \
        -DCMAKE_BUILD_TYPE=Release \
        -DCMAKE_INSTALL_LIBDIR=lib \
        -DBUILD_SHARED_LIBS=ON \
        -DOQS_BUILD_ONLY_LIB=ON \
        -DOQS_DIST_BUILD=ON \
        -DOQS_MINIMAL_BUILD="SIG_ml_dsa;SIG_falcon;SIG_mayo;SIG_snova" \
    && cmake --build /tmp/liboqs/build --parallel \
    && cmake --install /tmp/liboqs/build \
    && rm -rf /tmp/liboqs

ENV LD_LIBRARY_PATH=/usr/local/lib

WORKDIR /app

# Cache dependencies
COPY go.mod go.sum ./
RUN go mod download

# Copy source
COPY . .

# liboqs-go ships its own pkg-config file (liboqs-go.pc) inside the Go module
# cache (.config/). On Alpine/musl, raise default thread stack size to 2 MiB so
# large PQC schemes (ML-DSA-87, MAYO-5, SNOVA_60_10_4) do not overflow musl's
# 128 KiB default C stack under cgo.
RUN OQSGO_DIR="$(go env GOMODCACHE)/$(go list -m -f '{{.Path}}@{{.Version}}' github.com/open-quantum-safe/liboqs-go)" \
    && PKG_CONFIG_PATH="$OQSGO_DIR/.config:$OQSGO_DIR/.config-static:$PKG_CONFIG_PATH" \
       CGO_ENABLED=1 \
       CGO_LDFLAGS="-Wl,-z,stack-size=2097152" \
       go build -trimpath -ldflags "-w -s" -o /app/bin/main ./cmd/app/main.go

# ── Runtime stage (minimal Alpine) ──────────────────────────────────
FROM alpine:3

RUN apk add --no-cache ca-certificates libcrypto3 libssl3 \
    && adduser -D -H -u 10001 oracle

COPY --from=builder /usr/local/lib/liboqs.so* /usr/local/lib/

ENV LD_LIBRARY_PATH=/usr/local/lib

WORKDIR /app

COPY --from=builder /app/bin/main .

USER oracle

EXPOSE 9000

CMD ["./main"]
