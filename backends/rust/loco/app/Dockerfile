FROM rust:1.100.1 AS build
WORKDIR /usr/src/app
COPY Cargo.toml Cargo.lock ./
COPY migration ./migration
COPY src ./src
RUN cargo build --release --locked

FROM debian:13.8-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /usr/src/app/target/release/loco_app-cli /usr/local/bin/app
COPY config ./config
ENV LOCO_ENV=production
EXPOSE 8000
CMD ["app", "start", "--no-banner"]
