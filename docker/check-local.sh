#!/bin/sh
# Run after npm run docker:up. Check again after the services' 30s health interval.
set -eu
for delay in 0 32; do
  sleep "$delay"
  for port in 3000 3001; do
    status=$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port/health")
    echo "$port /health HTTP $status"
    test "$status" = 200
  done
done

curl -fsS --max-time 10 -o /dev/null http://127.0.0.1:9090/-/ready
curl -fsS --max-time 10 -o /dev/null http://127.0.0.1:3333/api/health
for service in mongodb redis clickhouse core-engine customer-api grafana prometheus; do
  id=$(docker compose ps -q "$service")
  test -n "$id"
  state=$(docker inspect -f '{{.State.Status}} {{.RestartCount}}' "$id")
  echo "$service: $state"
  test "$state" = 'running 0'
done
