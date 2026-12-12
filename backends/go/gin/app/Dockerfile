FROM golang:1.27.5 AS builder
WORKDIR /app
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -o server .

FROM alpine:3.25.0
WORKDIR /root/
RUN apk --no-cache add ca-certificates curl
COPY --from=builder /app/server /app/migration.sql ./
ENV GIN_MODE=release
EXPOSE 8000
CMD ["./server"]
