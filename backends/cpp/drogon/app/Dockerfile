FROM debian:trixie-20261123-slim AS build
ARG DROGON_VERSION=v1.9.14
ARG JWT_CPP_VERSION=v0.7.3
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
# jwt-cpp (header-only, OpenSSL + bundled picojson) for the app_mix JWT filter.
RUN git clone --depth 1 --branch "$JWT_CPP_VERSION" https://github.com/Thalhammer/jwt-cpp.git /jwt-cpp \
 && cmake -S /jwt-cpp -B /jwt-cpp/build -DJWT_BUILD_EXAMPLES=OFF -DJWT_BUILD_TESTS=OFF \
 && cmake --install /jwt-cpp/build && rm -rf /jwt-cpp
WORKDIR /src
COPY CMakeLists.txt main.cc app_mix.h app_mix.cc ./
RUN cmake -S . -B build -DCMAKE_BUILD_TYPE=Release && cmake --build build -j 4

FROM debian:trixie-20261123-slim
RUN apt-get update && apt-get install -y --no-install-recommends libjsoncpp26 libuuid1 zlib1g libssl3t64 libpq5 \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/build/app /usr/local/bin/app
EXPOSE 8000
CMD ["app"]
