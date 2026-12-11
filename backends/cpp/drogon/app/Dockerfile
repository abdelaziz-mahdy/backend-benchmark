FROM debian:trixie-20261123-slim AS build
ARG DROGON_VERSION=v1.9.14
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates git cmake make g++ libjsoncpp-dev uuid-dev zlib1g-dev libssl-dev libpq-dev \
 && rm -rf /var/lib/apt/lists/*
# Drogon pinned by tag; its trantor submodule comes with it.
RUN git clone --depth 1 --branch "$DROGON_VERSION" --recurse-submodules --shallow-submodules \
      https://github.com/drogonframework/drogon.git /drogon \
 && cmake -S /drogon -B /drogon/build -DCMAKE_BUILD_TYPE=Release -DBUILD_EXAMPLES=OFF \
      -DBUILD_CTL=OFF -DBUILD_ORM=ON -DBUILD_POSTGRESQL=ON -DBUILD_MYSQL=OFF -DBUILD_SQLITE=OFF \
      -DBUILD_REDIS=OFF -DBUILD_BROTLI=OFF -DBUILD_YAML_CONFIG=OFF -DBUILD_TESTING=OFF \
 && cmake --build /drogon/build -j 4 && cmake --install /drogon/build && rm -rf /drogon
WORKDIR /src
COPY CMakeLists.txt main.cc ./
RUN cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j 4

FROM debian:trixie-20261123-slim
RUN apt-get update && apt-get install -y --no-install-recommends libjsoncpp26 libuuid1 zlib1g libssl3t64 libpq5 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/build/app /usr/local/bin/app
EXPOSE 8000
CMD ["app"]
