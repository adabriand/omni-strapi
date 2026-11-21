#!/usr/bin/env bash
#
# Backup do schema `public` do Supabase Postgres via pg_dump.
# Gera backup_supabase_<data>.sql idempotente (DROP ... IF EXISTS), sem owners
# nem privilégios — pronto para restaurar em outro projeto Supabase.
#
# Uso:
#   export SUPABASE_DB_URL="postgresql://USER:SENHA@HOST:5432/postgres"
#   bash scripts/backup.sh
#
# A connection string pode ser a Direct (db.<ref>.supabase.co) ou a Session
# Pooler (aws-0-<regiao>.pooler.supabase.com:5432). NUNCA versione a senha:
# sempre passe via SUPABASE_DB_URL. Os .sql vão para backups/ (já ignorado pelo git).
#
set -euo pipefail

# Resolve <repo>/ e <repo>/backups/ a partir da localização do script (independe do CWD).
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_DIR="$REPO_DIR/backups"
mkdir -p "$BACKUP_DIR"

# Fallback: se SUPABASE_DB_URL não foi passada, monta a partir do .env do repo
# (DATABASE_*). O override por env var continua valendo (ex.: apontar pro Direct).
if [ -z "${SUPABASE_DB_URL:-}" ] && [ -f "$REPO_DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$REPO_DIR/.env"
  set +a
  if [ -n "${DATABASE_HOST:-}" ] && [ -n "${DATABASE_PASSWORD:-}" ]; then
    SUPABASE_DB_URL="postgresql://${DATABASE_USERNAME}:${DATABASE_PASSWORD}@${DATABASE_HOST}:${DATABASE_PORT:-5432}/${DATABASE_NAME:-postgres}"
  fi
fi

# Exige a variável (passada ou derivada do .env); nunca hardcode a senha no script.
: "${SUPABASE_DB_URL:?Defina SUPABASE_DB_URL ou configure DATABASE_* no .env (export SUPABASE_DB_URL=\"postgresql://...\")}"

STAMP=$(date +%Y-%m-%d_%H%M)
OUT="$BACKUP_DIR/backup_supabase_${STAMP}.sql"

# SSL exigido pelo Supabase. Passamos via PGSSLMODE (env var) em vez de
# concatenar ?sslmode=require na URL, para não quebrar caso a URL já tenha
# query params.
PGSSLMODE=require pg_dump "$SUPABASE_DB_URL" \
  -n public \
  --clean --if-exists \
  --quote-all-identifiers \
  --no-owner --no-privileges \
  --verbose \
  -f "$OUT"

echo "✅ Backup salvo em $OUT ($(du -h "$OUT" | cut -f1))"
