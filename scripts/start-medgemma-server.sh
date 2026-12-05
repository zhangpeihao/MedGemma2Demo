#!/usr/bin/env bash
# Start a local MedGemma 2 llama.cpp service used by MedGemma2Demo.
#
# Supports both open-weight variants:
#   26B-A4B  (Gemma 4 MoE, 26B total / ~4B active)  -> medgemma-2-26B-A4B-it-Q4_K_M.gguf
#   E4B      (Gemma 4 edge, ~4.5B effective)        -> medgemma-2-E4B-it-Q4_K_M.gguf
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
# The 26B-A4B weights are ~17.5 GB (Q4_K_M) versus ~5.3 GB for E4B. On a
# 64 GB unified-memory machine, run one variant at a time: keeping both
# resident exhausts the Metal working set and llama.cpp then fails with
# "Compute error. (Insufficient Memory)". The MoE variant activates only ~4B
# parameters per token, so it is slower per token than the dense E4B model.
#
# Required environment:
#   MEDGEMMA_MODEL_DIR   directory holding the GGUF weights and the mmproj file
#   LLAMA_SERVER_BIN     path to a llama-server build with "gemma4" support
#
# Optional environment overrides:
#   LLAMA_MODEL_FILE       full path to the model GGUF (default: auto-detect)
#   LLAMA_MMPROJ_FILE      full path to the vision projector GGUF
#   LLAMA_VARIANT          26B-A4B | E4B, default auto-detect from the filename
#   LLAMA_ALIAS            model name reported by /v1/models, default derived
#   LLAMA_HOST             default 127.0.0.1
#   LLAMA_PORT             default 8081
#   LLAMA_CTX              total context across slots, default 32768
#   LLAMA_SLOTS            parallel slots, default 2
#   LLAMA_REASONING_BUDGET thinking token cap, default 384
set -euo pipefail

: "${MEDGEMMA_MODEL_DIR:?set MEDGEMMA_MODEL_DIR to the directory with the MedGemma 2 GGUF files}"
: "${LLAMA_SERVER_BIN:?set LLAMA_SERVER_BIN to a llama-server binary that supports the gemma4 architecture}"

MODEL_DIR="$MEDGEMMA_MODEL_DIR"

# Auto-detect the variant from whichever model file is present.
detect_variant() {
  local candidate
  for candidate in "$MODEL_DIR"/*.gguf; do
    [ -e "$candidate" ] || continue
    case "$(basename "$candidate")" in
      *mmproj*) continue ;;
      *26B-A4B*) echo "26B-A4B"; return ;;
      *E4B*)     echo "E4B";     return ;;
    esac
  done
  echo ""
}

VARIANT="${LLAMA_VARIANT:-$(detect_variant)}"
if [ -z "$VARIANT" ]; then
  echo "cannot determine the model variant from the GGUF files in $MODEL_DIR" >&2
  echo "set LLAMA_VARIANT=26B-A4B or LLAMA_VARIANT=E4B explicitly" >&2
  exit 1
fi

case "$VARIANT" in
  26B-A4B)
    DEFAULT_MODEL="medgemma-2-26B-A4B-it-Q4_K_M.gguf"
    DEFAULT_MMPROJ="mmproj-medgemma-2-26B-A4B-it-Q8_0.gguf"
    DEFAULT_ALIAS="medgemma-2-26b-a4b"
    ;;
  E4B)
    DEFAULT_MODEL="medgemma-2-E4B-it-Q4_K_M.gguf"
    DEFAULT_MMPROJ="mmproj-medgemma-2-E4B-it-Q8_0.gguf"
    DEFAULT_ALIAS="medgemma-2-e4b"
    ;;
  *)
    echo "unknown LLAMA_VARIANT: $VARIANT (expected 26B-A4B or E4B)" >&2
    exit 1
    ;;
esac

MODEL="${LLAMA_MODEL_FILE:-$MODEL_DIR/$DEFAULT_MODEL}"
MMPROJ="${LLAMA_MMPROJ_FILE:-$MODEL_DIR/$DEFAULT_MMPROJ}"
ALIAS="${LLAMA_ALIAS:-$DEFAULT_ALIAS}"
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

echo "starting $ALIAS on http://$HOST:$PORT (variant=$VARIANT, ctx=$CTX, slots=$SLOTS)" >&2

exec "$LLAMA_SERVER_BIN" \
  -m "$MODEL" \
  --mmproj "$MMPROJ" \
  --alias "$ALIAS" \
  --host "$HOST" \
  --port "$PORT" \
  -ngl 99 \
  -c "$CTX" \
  -np "$SLOTS" \
  --jinja \
  --reasoning-budget "$REASONING_BUDGET"
