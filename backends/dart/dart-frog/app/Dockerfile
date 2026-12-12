FROM dart:3.14.3 AS build
RUN dart pub global activate dart_frog_cli 1.2.16
ENV PATH="$PATH:/root/.pub-cache/bin"
WORKDIR /app
COPY pubspec.yaml pubspec.lock ./
RUN dart pub get
COPY . .
# `dart_frog build` generates the production server (build/bin/server.dart,
# with main.dart as its custom entrypoint); then AOT-compile it, as the
# Dockerfile that dart_frog build generates does.
RUN dart_frog build && \
    cd build && \
    dart pub get --offline && \
    dart build cli -t bin/server.dart -o /dist

FROM scratch
COPY --from=build /runtime/ /
COPY --from=build /dist/bundle/ /app/
ENV PORT=8000
EXPOSE 8000
CMD ["/app/bin/server"]
