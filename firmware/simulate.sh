#!/usr/bin/env bash
# Pretend to be an ECOBOX machine: same HTTP calls as firmware/ecobox/ecobox.ino.
# Usage: firmware/simulate.sh <device-token> [api-base] [seconds-between-deposits] [card-code]
# card-code: deposits alternate between that points card and guest (get a code from the "Get a points card" button).
# Token: cd api && npm run cli -- machine EB-SIM "Simulator"   (prints it once)
set -euo pipefail
TOKEN=${1:?device token required}; API=${2:-http://127.0.0.1:3001/api}; EVERY=${3:-5}; CARD=${4:-}; n=0
MATS=(cardboard plastic tape); declare -A KG=([cardboard]=0 [plastic]=0 [tape]=0)
declare -A CAP=([cardboard]=20 [plastic]=8 [tape]=3) # kg at 100% full
declare -A FULL=() SHUT=() NOTHING=() # failed attempts since the last readings post, per slot

post() { curl -sS -o /dev/null -w "%{http_code}" -X POST "$API/$1" -H "Authorization: Bearer $TOKEN" \
          -H "Accept: application/json" -H "Content-Type: application/json" -d "$2" || true; } # API down = 000, keep going
CLOSED="" # readings reply lists the slots staff closed; refuse those like the firmware

while true; do
  m=${MATS[RANDOM % 3]}
  # Firmware refuses deposits at >=95% full; restart the script to "empty" the bins.
  # Readings still go out when full, like the firmware: they are the heartbeat.
  if [[ $CLOSED == *"\"$m\""* ]]; then
    echo "$(date +%T) $m closed by staff, refused"; SHUT[$m]=$(( ${SHUT[$m]:-0} + 1 ))
  elif (( RANDOM % 20 == 0 )); then
    echo "$(date +%T) $m pressed, nothing put in"; NOTHING[$m]=$(( ${NOTHING[$m]:-0} + 1 ))
  elif awk -v a="${KG[$m]}" -v c="${CAP[$m]}" 'BEGIN { exit !(a/c >= .95) }'; then
    echo "$(date +%T) $m full, refused"; FULL[$m]=$(( ${FULL[$m]:-0} + 1 ))
  else
    w=$(awk -v r=$RANDOM -v m="$m" 'BEGIN { max = m=="cardboard" ? 1.5 : m=="plastic" ? 0.4 : 0.08; printf "%.3f", 0.01 + r/32767*max }')
    KG[$m]=$(awk -v a="${KG[$m]}" -v b="$w" 'BEGIN { printf "%.3f", a+b }')
    user=""; [[ -n $CARD && $((n++ % 2)) -eq 0 ]] && user="\"user_code\":\"$CARD\","
    code=$(post collections "{\"event_id\":\"$(cat /proc/sys/kernel/random/uuid)\",$user\"items\":[{\"material\":\"$m\",\"weight_kg\":$w}]}")
    echo "$(date +%T) deposit $m ${w} kg ${user:+(card) }-> $code"
  fi

  readings=$(for k in "${MATS[@]}"; do
    awk -v k="$k" -v kg="${KG[$k]}" -v cap="${CAP[$k]}" -v a="${FULL[$k]:-0}" -v b="${SHUT[$k]:-0}" -v c="${NOTHING[$k]:-0}" \
      'BEGIN { f=int(kg/cap*100); if (f>100) f=100;
      printf "{\"compartment\":\"%s\",\"weight_kg\":%s,\"fill_level\":%d,\"failed\":{\"full\":%d,\"closed\":%d,\"nothing\":%d}}\n", k, kg, f, a, b, c }'
  done | paste -sd,)
  CLOSED=$(curl -sS -X POST "$API/machines/readings" -H "Authorization: Bearer $TOKEN" -H "Accept: application/json" \
           -H "Content-Type: application/json" -d "{\"readings\":[$readings]}" || true)
  [[ $CLOSED == *'"ok":true'* ]] && FULL=() SHUT=() NOTHING=() # counted on the server now
  echo "           readings -> ${CLOSED:-no reply}"
  sleep "$EVERY"
done
