#!/usr/bin/env bash
# Phase 9 嗜好メモリ integration テスト用の使い捨て Postgres を起動する。
#
# 用途:
#   実 Postgres に Supabase migrations を適用した専用 DB を立て、
#   `go test -p 1 -tags integration ./...` の DATABASE_URL を提供する。
#
# ⚠️  このテストは `TRUNCATE auth.users CASCADE` を行う (testsupport/pgtest)。
#     dev / 本番 DB には絶対に向けないこと。本スクリプトの使い捨て DB 専用。
#
# 前提: nix (PostgreSQL 17 を `nix shell nixpkgs#postgresql_17` で取得)。
#       Supabase ローカル (`supabase start`) があればそちらの DB に
#       `vodai_test` を作って使ってもよい (その場合は手動で migrations 適用)。
#
# 使い方:
#   eval "$(backend/scripts/pref-integration-db.sh start)"   # DATABASE_URL を export
#   (cd backend && go test -p 1 -tags integration ./...)
#   backend/scripts/pref-integration-db.sh stop
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DATA="${PREF_PGDATA:-/tmp/vodai-pref-it/data}"
SOCK="${PREF_PGSOCK:-/tmp/vodai-pref-it/sock}"
DB="vodai_test"
PG="nix shell nixpkgs#postgresql_17 --command"

cmd="${1:-start}"

case "$cmd" in
  start)
    if ! $PG pg_ctl -D "$DATA" status >/dev/null 2>&1; then
      rm -rf "$DATA" "$SOCK"; mkdir -p "$DATA" "$SOCK"
      $PG initdb -D "$DATA" -U postgres --auth=trust --encoding=UTF8 >/dev/null 2>&1
      $PG pg_ctl -D "$DATA" -l "$DATA/server.log" \
        -o "-c listen_addresses='' -k $SOCK" -w start >/dev/null
      $PG createdb -h "$SOCK" -U postgres "$DB"

      # Supabase 足場 (auth スキーマ / ロール / auth.uid())
      $PG psql -h "$SOCK" -U postgres -d "$DB" -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='supabase_admin') THEN CREATE ROLE supabase_admin NOLOGIN; END IF;
END$$;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE IF NOT EXISTS auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
SQL

      # migrations 適用 (storage 依存 00012 / pg_cron 依存 00031 は Phase 9 と無関係なため skip)
      for f in "$ROOT"/supabase/migrations/000*.sql; do
        case "$(basename "$f")" in 00012_*|00031_*) continue;; esac
        $PG psql -h "$SOCK" -U postgres -d "$DB" -v ON_ERROR_STOP=1 -f "$f" >/dev/null
      done
    fi
    echo "export DATABASE_URL='postgres://postgres@/$DB?host=$SOCK'"
    ;;
  stop)
    $PG pg_ctl -D "$DATA" stop -m immediate >/dev/null 2>&1 || true
    rm -rf "$DATA" "$SOCK"
    ;;
  *)
    echo "usage: $0 {start|stop}" >&2; exit 1;;
esac
