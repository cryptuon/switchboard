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
