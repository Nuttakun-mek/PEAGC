#!/usr/bin/env bash
# The throwaway database of one test machine on GitHub (.github/workflows/e2e.yml). It takes about a
# minute to start, so `start` only sets it going, before the packages are there; `wait` waits for it.
set -euo pipefail
work=${RUNNER_TEMP:?only for the machines on GitHub}

case "${1:-}" in
  start)
    # Linux lends ports 32768-60999 to outgoing connections. Twice one of the database's ports was
    # lent out when Docker wanted it, and the run failed: "address already in use". Keep them free.
    sudo sysctl -q -w net.ipv4.ip_local_reserved_ports=54320-54329
    # Docker keeps its images and the database in memory: the machine is thrown away afterwards, and
    # writing to its disk costs a quarter of the time. They take about 4 of its 16 GB.
    sudo systemctl stop docker.socket docker containerd
    for folder in /var/lib/docker /var/lib/containerd; do
      sudo mkdir -p "$folder"
      sudo mount -t tmpfs -o size=10g tmpfs "$folder"
    done
    sudo systemctl start containerd docker
    nohup bash "$0" run 2>&1 < /dev/null | awk '{ print strftime("%H:%M:%S"), $0; fflush() }' > "$work/database.log" &
    ;;
  run)
    trap 'echo $? > "$work/database.exit"' EXIT
    # The same version as in package-lock.json, without waiting for `npm ci`.
    version=$(node -p 'require("./package-lock.json").packages["node_modules/supabase"].version')
    npm install --prefix "$work/cli" --no-audit --no-fund "supabase@$version"
    # The usual registry limits downloads per address, and these machines share theirs: "Data limit
    # exceeded" cost one machine in five up to a minute and a half. GitHub's own copy has no limit.
    export SUPABASE_INTERNAL_IMAGE_REGISTRY=ghcr.io
    # A step of `supabase start` that only `supabase db diff` profits from; it costs ten seconds here.
    export SUPABASE_EXPERIMENTAL_PGDELTA_ENABLED=false
    supabase="$work/cli/node_modules/.bin/supabase"
    # Services the tests do not use are left out.
    start() { "$supabase" start -x edge-runtime,imgproxy,logflare,mailpit,postgres-meta,realtime,studio,vector; }
    # A second try covers a download that broke off. A migration that fails, fails both times.
    start || { "$supabase" stop --no-backup; echo "--- second try"; start; }
    # The database API hangs up after a counting request (HEAD) without saying so, and the gateway in
    # front of it loses the next call it sends down that connection: a 502 in whichever test is running,
    # on about one machine in fourteen. With a new connection for every call there is nothing to lose.
    docker exec -e KONG_UPSTREAM_KEEPALIVE_POOL_SIZE=0 "$(docker ps --quiet --filter name=supabase_kong_)" \
      kong reload --nginx-conf /home/kong/custom_nginx.template || echo "--- the gateway kept its own settings"
    ;;
  wait)
    for _ in $(seq 600); do [ -s "$work/database.exit" ] && break; sleep 0.5; done
    grep -vE "Pulling|Pulled|Waiting|Downloading|Download complete|Extracting|Verifying|Pull complete|Already exists|NOTICE" "$work/database.log" || true
    exit "$(cat "$work/database.exit" 2>/dev/null || echo 1)"
    ;;
  *)
    echo "Usage: ci-database.sh start|wait" >&2
    exit 2
    ;;
esac
