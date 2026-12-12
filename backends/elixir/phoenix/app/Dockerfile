# Elixir 1.20.5 on Erlang/OTP 29.2 (Debian 13), pinned by digest.
FROM elixir:1.20.5-otp-29-slim@sha256:88ed0635dc7159f4429349e4b941f06df01deb3e998d75f30386594f2ec19d3b AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
ENV MIX_ENV=prod
WORKDIR /app
RUN mix local.hex --force && mix local.rebar --force
COPY mix.exs mix.lock ./
COPY config/config.exs config/prod.exs config/
RUN mix deps.get --only prod && mix deps.compile
COPY priv priv
COPY lib lib
COPY config/runtime.exs config/
COPY rel rel
RUN mix release

FROM debian:13.8-slim
RUN apt-get update && apt-get install -y --no-install-recommends libssl3t64 libstdc++6 libtinfo6 libsctp1 \
    && rm -rf /var/lib/apt/lists/*
ENV LANG=C.UTF-8 RELEASE_DISTRIBUTION=none
WORKDIR /app
COPY --from=build /app/_build/prod/rel/notes ./
EXPOSE 8000
# Run the Ecto migrations (retrying while Postgres starts), then serve.
# vm.args sets +S 2:2 (two schedulers for the two CPUs of the cpuset).
CMD ["sh", "-c", "/app/bin/migrate && exec /app/bin/server"]
