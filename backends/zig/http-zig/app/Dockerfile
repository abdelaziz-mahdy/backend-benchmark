FROM alpine:3.25.0 AS build

# Official Zig release tarball for the build machine's arch, checksum from
# https://ziglang.org/download/index.json
ARG ZIG_VERSION=0.17.1
ARG ZIG_SHA256_X86_64=3581863e3cbcfd0fce0efc682ce7e9e93da96668a977791d356a26d2a7e9b17a
ARG ZIG_SHA256_AARCH64=a1546d5646eb184437918d6635ca6b762a0e889eac09cef720ee7a1ed3fe7795
RUN apk add --no-cache curl xz \
 && arch="$(uname -m)" \
 && case "$arch" in \
      x86_64) sha="$ZIG_SHA256_X86_64" ;; \
      aarch64) sha="$ZIG_SHA256_AARCH64" ;; \
      *) echo "unsupported arch $arch" >&2; exit 1 ;; \
    esac \
 && curl -fsSL -o /tmp/zig.tar.xz "https://ziglang.org/download/${ZIG_VERSION}/zig-${arch}-linux-${ZIG_VERSION}.tar.xz" \
 && echo "$sha  /tmp/zig.tar.xz" | sha256sum -c - \
 && mkdir /opt/zig \
 && tar -xJf /tmp/zig.tar.xz -C /opt/zig --strip-components=1 \
 && rm /tmp/zig.tar.xz
ENV PATH="/opt/zig:${PATH}"

WORKDIR /app

# Dependencies first (http.zig, pg.zig pinned by commit in build.zig.zon).
COPY build.zig build.zig.zon ./
RUN zig build --fetch

COPY src ./src
# Static binary (no libc), baseline CPU like the other compiled backends.
RUN zig build -Doptimize=ReleaseFast -Dcpu=baseline --prefix /out

FROM alpine:3.25.0
# curl, as in the Go image, for poking the health path from inside.
RUN apk add --no-cache curl
WORKDIR /app
COPY --from=build /out/bin/server ./server
EXPOSE 8000
CMD ["./server"]
