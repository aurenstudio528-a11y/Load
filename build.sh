#!/bin/sh
# Gera config.js a partir de SUPABASE_URL e SUPABASE_PUBLISHABLE_KEY (Netlify > Environment variables).
set -eu
[ -n "${SUPABASE_URL:-}" ] && [ -n "${SUPABASE_PUBLISHABLE_KEY:-}" ] || { echo "Sem variáveis: usando o config.js do repositório."; exit 0; }
case "$SUPABASE_PUBLISHABLE_KEY" in
  sb_publishable_*) ;;
  *) echo "ERRO: use a chave publicável (sb_publishable_...)." >&2; exit 1 ;;
esac
printf 'window.RADAR_CONFIG = { url: "%s", key: "%s" };\n' "$SUPABASE_URL" "$SUPABASE_PUBLISHABLE_KEY" > config.js
