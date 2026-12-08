#!/usr/bin/env bash
set -euo pipefail

ENDPOINT="${1:-}"
if [ -z "$ENDPOINT" ]; then
  echo "Usage: $0 <cron-endpoint-name>" >&2
  exit 1
fi

# Load variables either from single GitHub Secret ENV_VAR or local .env file
load_env_block() {
  local raw="$1"
  while IFS= read -r line || [ -n "$line" ]; do
    line="${line%$'\r'}"
    # Skip empty lines and comments
    [[ -z "${line// }" ]] && continue
    [[ "$line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$line" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
      local key="${BASH_REMATCH[1]}"
      local val="${BASH_REMATCH[2]}"
      # Strip matching surrounding single or double quotes
      if [[ "$val" =~ ^\"(.*)\"$ ]]; then
        val="${BASH_REMATCH[1]}"
      elif [[ "$val" =~ ^\'(.*)\'$ ]]; then
        val="${BASH_REMATCH[1]}"
      fi
      export "$key=$val"
    fi
  done <<< "$raw"
}

if [ -n "${ENV_VAR:-}" ]; then
  load_env_block "$ENV_VAR"
elif [ -f ".env" ]; then
  load_env_block "$(cat .env)"
else
  echo "Error: ENV_VAR secret is empty and no local .env file found." >&2
  exit 1
fi

if [ -z "${APP_URL:-}" ] || [ -z "${CRON_SECRET:-}" ]; then
  echo "Error: APP_URL and CRON_SECRET must be set inside ENV_VAR." >&2
  exit 1
fi

TARGET_URL="${APP_URL%/}/api/cron/${ENDPOINT}"
echo "Triggering cron endpoint: ${TARGET_URL}"

curl -sfS -X GET "$TARGET_URL" \
  -H "Authorization: Bearer ${CRON_SECRET}" \
  -H "Content-Type: application/json"
echo ""
