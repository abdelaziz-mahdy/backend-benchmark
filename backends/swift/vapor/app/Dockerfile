FROM swift:6.4.3-resolute AS build
WORKDIR /build
COPY Package.swift Package.resolved ./
RUN swift package resolve --force-resolved-versions
COPY Sources ./Sources
RUN swift build -c release --static-swift-stdlib --force-resolved-versions \
 && cp "$(swift build -c release --show-bin-path)/App" /build/app

FROM swift:6.4.3-resolute-slim
COPY --from=build /build/app /usr/local/bin/app
# Production environment, warnings and errors only (no per-request logging).
ENV LOG_LEVEL=warning
EXPOSE 8000
CMD ["app", "serve", "--env", "production", "--hostname", "0.0.0.0", "--port", "8000"]
