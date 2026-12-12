# The Go image is the one the Go backends already build with, so measuring
# the load tool downloads nothing new.
FROM golang:1.27.5 AS build
WORKDIR /src
COPY main.go .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /calibrate main.go

FROM scratch
COPY --from=build /calibrate /calibrate
EXPOSE 8000
ENTRYPOINT ["/calibrate"]
