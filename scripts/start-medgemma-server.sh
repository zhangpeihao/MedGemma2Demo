#!/usr/bin/env bash
# Start the local MedGemma 2 (E4B) llama.cpp service used by MedGemma2Demo.
#
# Notes:
#  - Requires a llama.cpp build that supports the "gemma4" architecture
#    (MedGemma 2 is Gemma 4 based). The Homebrew build is too old for this.
#  - --reasoning-budget caps the thinking trace so the final answer always
#    lands in message.content, which is what the demo app reads.
#  - --mmproj enables the vision projector for medical image analysis.
#
# IMPORTANT: llama.cpp splits -c across the parallel slots:
#     n_ctx_slot = CTX / SLOTS
# The agent endpoint builds a multi-turn tool-calling history (system prompt +
# FHIR records + several tool results) that needs well over 4096 tokens. With
# CTX=16384 SLOTS=4 each slot only gets 4096 tokens, and long requests are
# truncated mid-conversation. The defaults below keep 16384 tokens per slot
# while still allowing two concurrent requests. If you raise SLOTS for a batch
# run, raise CTX by the same factor.
#
# Required environment:
#   MEDGEMMA_MODEL_DIR   directory holding the GGUF weights and the mmproj file
#   LLAMA_SERVER_BIN     path to a llama-server build with "gemma4" support
#
# Optional environment overrides:
#   LLAMA_MODEL_FILE       full path to the model GGUF (default: under MODEL_DIR)
#   LLAMA_MMPROJ_FILE      full path to the vision projector GGUF
#   LLAMA_HOST             default 127.0.0.1
#   LLAMA_PORT             default 8081
#   LLAMA_CTX              total context across slots, default 32768
#   LLAMA_SLOTS            parallel slots, default 2
#   LLAMA_REASONING_BUDGET thinking token cap, default 384
set -euo pipefail

: "${MEDGEMMA_MODEL_DIR:?set MEDGEMMA_MODEL_DIR to the directory with the MedGemma 2 GGUF files}"
: "${LLAMA_SERVER_BIN:?set LLAMA_SERVER_BIN to a llama-server binary that supports the gemma4 architecture}"

MODEL_DIR="$MEDGEMMA_MODEL_DIR"
MODEL="${LLAMA_MODEL_FILE:-$MODEL_DIR/medgemma-2-E4B-it-Q4_K_M.gguf}"
MMPROJ="${LLAMA_MMPROJ_FILE:-$MODEL_DIR/mmproj-medgemma-2-E4B-it-Q8_0.gguf}"
HOST="${LLAMA_HOST:-127.0.0.1}"
PORT="${LLAMA_PORT:-8081}"
CTX="${LLAMA_CTX:-32768}"
SLOTS="${LLAMA_SLOTS:-2}"
REASONING_BUDGET="${LLAMA_REASONING_BUDGET:-384}"

for f in "$LLAMA_SERVER_BIN" "$MODEL" "$MMPROJ"; do
  if [ ! -e "$f" ]; then
    echo "missing required file: $f" >&2
    exit 1
  fi
done

exec "$LLAMA_SERVER_BIN" \
  -m "$MODEL" \
  --mmproj "$MMPROJ" \
  --alias medgemma-2-e4b \
  --host "$HOST" \
  --port "$PORT" \
  -ngl 99 \
  -c "$CTX" \
  -np "$SLOTS" \
  --jinja \
  --reasoning-budget "$REASONING_BUDGET"
