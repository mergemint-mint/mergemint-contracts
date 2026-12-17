#!/usr/bin/env bash
# Env-var exposure audit (#1441). Fails on:
#  - console.* calls that print process.env / import.meta.env wholesale
#  - frontend import.meta.env.<NAME> usages other than VITE_*, MODE, DEV, PROD, SSR, BASE_URL
#  - backend tracing/println of secret-looking env names
set -u
fail=0

if grep -rnE "console\.[a-z]+\(\s*(process\.env|import\.meta\.env)\s*[,)]" \
  --include='*.ts' --include='*.tsx' --include='*.js' --include='*.jsx' --include='*.mjs' \
  --exclude-dir=node_modules --exclude-dir=dist . ; then
  echo "ERROR: console output of whole env object" >&2; fail=1
fi

if grep -rnoE "import\.meta\.env\.[A-Za-z_]+" frontend/src 2>/dev/null \
  | grep -vE "import\.meta\.env\.(VITE_[A-Za-z_]+|MODE|DEV|PROD|SSR|BASE_URL)$"; then
  echo "ERROR: non-VITE_ env var used in frontend" >&2; fail=1
fi

if grep -rnE "(tracing::|println!|eprintln!|format!).*(ADMIN_API_TOKEN|SECRET|PRIVATE_KEY|PASSWORD|DATABASE_URL)" \
  mergemint-backend/src --include='*.rs' | grep -v "_ENV\b.*=" | grep -E "env::var"; then
  echo "ERROR: backend logs a secret env var" >&2; fail=1
fi

exit $fail
