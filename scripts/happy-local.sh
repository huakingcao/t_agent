#!/usr/bin/env bash
set -euo pipefail
task_root=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
export HAPPY_HOME_DIR="$task_root/.state/happy"
export HAPPY_LOCAL_CORE_ROOT="$task_root"
export CODEX_HOME="${CODEX_HOME:-$HOME/.codex}"
exec node "$task_root/runtime/happy/bin/happy.mjs" "$@"
