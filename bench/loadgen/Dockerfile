# The load generator: loadpump, an HTTP load tool with an open (constant
# arrival rate) model and a closed one, which prints one JSON per step. It
# replaced vegeta, whose own cost capped the fastest backends' results.
# https://github.com/abdelaziz-mahdy/loadpump
FROM golang:1.27.5-alpine AS build
RUN CGO_ENABLED=0 go install github.com/abdelaziz-mahdy/loadpump@v0.5.0

FROM alpine:3.25.0
COPY --from=build /go/bin/loadpump /usr/local/bin/
ENTRYPOINT ["sh", "-c"]
