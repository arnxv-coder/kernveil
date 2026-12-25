#!/usr/bin/env bash
# Off-site logical backup of the Kernscan Postgres database (Neon / Vercel Postgres).
# Usage: DATABASE_URL="postgres://..." ./scripts/backup-db.sh [output-dir]
# Requires pg_dump (postgresql-client) matching or newer than the server major version.
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is not set. Use the pooled or direct connection string from Neon." >&2
  exit 1
fi
if ! command -v pg_dump >/dev/null 2>&1; then
  echo "pg_dump not found. Install postgresql-client first." >&2
  exit 1
fi

out_dir="${1:-backups}"
mkdir -p "$out_dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="$out_dir/kernscan-$stamp.dump"

# Custom format is compressed, restorable with pg_restore, and does not lock reads for the duration.
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges --file="$file"
chmod 600 "$file"
echo "wrote $file ($(du -h "$file" | cut -f1))"

# Retention: keep the newest 14 dumps in the output directory.
ls -1t "$out_dir"/kernscan-*.dump 2>/dev/null | tail -n +15 | xargs -r rm -f --
