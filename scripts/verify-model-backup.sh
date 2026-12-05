#!/usr/bin/env bash
# Verify a model backup against the local sources.
#
# Compares file size first, then a full SHA-256 digest.
#
# Required environment:
#   BACKUP_ROOT   directory that holds the backup (e.g. /mnt/nas/models)
#
# Optional environment:
#   MODEL_PAIRS   newline-separated "source|destination" pairs. When unset,
#                 a default set of MedGemma 2 / Inkling 2 / Baichuan M2 /
#                 Ternary-Bonsai pairs is used, with sources resolved relative
#                 to MODEL_SRC_ROOT.
#   MODEL_SRC_ROOT root directory that contains the source model trees
set -uo pipefail

: "${BACKUP_ROOT:?set BACKUP_ROOT to the directory that holds the backup}"
: "${MODEL_SRC_ROOT:?set MODEL_SRC_ROOT to the directory that holds the source model trees}"

if [ -n "${MODEL_PAIRS:-}" ]; then
  PAIRS="$MODEL_PAIRS"
else
  PAIRS="$(cat <<EOF
$MODEL_SRC_ROOT/MedGemma2-E4B/medgemma-2-E4B-it-Q4_K_M.gguf|$BACKUP_ROOT/MedGemma2-E4B/medgemma-2-E4B-it-Q4_K_M.gguf
$MODEL_SRC_ROOT/MedGemma2-E4B/mmproj-medgemma-2-E4B-it-Q8_0.gguf|$BACKUP_ROOT/MedGemma2-E4B/mmproj-medgemma-2-E4B-it-Q8_0.gguf
$MODEL_SRC_ROOT/Inkling2/models/Inkling-2-Mini-IQ4_NL.gguf|$BACKUP_ROOT/Inkling2/Inkling-2-Mini-IQ4_NL.gguf
$MODEL_SRC_ROOT/Inkling2/models/mmproj-Inkling-2-Mini-Q8_0.gguf|$BACKUP_ROOT/Inkling2/mmproj-Inkling-2-Mini-Q8_0.gguf
$MODEL_SRC_ROOT/baichuan-inc.Baichuan-M2-32B.Q4_K_M.gguf|$BACKUP_ROOT/Baichuan-M2-32B/baichuan-inc.Baichuan-M2-32B.Q4_K_M.gguf
$MODEL_SRC_ROOT/ternary-bonsai/Ternary-Bonsai-2.5-27B-PQ2_0.gguf|$BACKUP_ROOT/Ternary-Bonsai-2.5-27B/Ternary-Bonsai-2.5-27B-PQ2_0.gguf
EOF
)"
fi

fail=0
printf "%-9s %-52s %s\n" "RESULT" "FILE" "DETAIL"
printf "%s\n" "------------------------------------------------------------------------"

while IFS= read -r pair; do
  [ -z "$pair" ] && continue
  src="${pair%%|*}"
  dst="${pair##*|}"
  name="$(basename "$dst")"

  if [ ! -f "$src" ]; then
    printf "%-9s %-52s %s\n" "SKIP" "$name" "source missing"
    continue
  fi
  if [ ! -f "$dst" ]; then
    printf "%-9s %-52s %s\n" "MISSING" "$name" "not on destination"
    fail=1
    continue
  fi

  s_size=$(stat -f %z "$src" 2>/dev/null || stat -c %s "$src")
  d_size=$(stat -f %z "$dst" 2>/dev/null || stat -c %s "$dst")
  if [ "$s_size" != "$d_size" ]; then
    printf "%-9s %-52s %s\n" "FAIL" "$name" "size $d_size != $s_size"
    fail=1
    continue
  fi

  s_hash=$(shasum -a 256 "$src" | awk '{print $1}')
  d_hash=$(shasum -a 256 "$dst" | awk '{print $1}')
  if [ "$s_hash" = "$d_hash" ]; then
    printf "%-9s %-52s %s\n" "OK" "$name" "sha256 ${s_hash:0:16}… (${s_size} bytes)"
  else
    printf "%-9s %-52s %s\n" "FAIL" "$name" "sha256 mismatch"
    fail=1
  fi
done <<< "$PAIRS"

printf "%s\n" "------------------------------------------------------------------------"
if [ "$fail" -eq 0 ]; then
  echo "ALL FILES VERIFIED OK"
else
  echo "VERIFICATION FAILED"
fi
exit "$fail"
