#!/bin/sh
# colab.sh <digichess-ai.zip> <run> [epochs]: trains on a Colab GPU, copies each checkpoint here and frees the GPU.
# Needs google-colab-cli, signed in. Run it again to go on from the last checkpoint.
set -eu
zip=$1; run=$2; epochs=${3:-30}; here=$(cd "$(dirname "$0")" && pwd); s=digichess-$run
runs=$(cd "$(dirname "$zip")/../ai/runs" && pwd); mkdir -p "$runs/$run"
tmp=$(mktemp -d); trap 'colab stop -s "$s" || true; rm -r "$tmp"' EXIT
colab new --gpu T4 -s "$s"
"$here/upload.sh" "$zip" "$s"
echo "import subprocess; subprocess.run('mkdir -p ai/runs/$run && unzip -qn $(basename "$zip") -d ai', shell=True, check=True, cwd='/content')" | colab exec -s "$s" --timeout 600
[ ! -f "$runs/$run/last.pt" ] || colab upload -s "$s" "$runs/$run/last.pt" "/content/ai/runs/$run/last.pt"
echo "import subprocess; job = subprocess.Popen('DATA=/content/ai exec python -u train.py $run synth/train.jsonl synth/val.jsonl $epochs > /content/log.txt 2>&1', shell=True, cwd='/content/ai/model')" | colab exec -s "$s"
lost=0
while [ $lost -lt 5 ]; do
  sleep 120
  state=$(echo "print('RUNNING' if job.poll() is None else f'ENDED {job.returncode}')" | colab exec -s "$s" 2>&1) || { lost=$((lost + 1)); continue; }
  lost=0
  colab download -s "$s" /content/log.txt "$runs/$run/log.txt" >/dev/null 2>&1 || true
  colab download -s "$s" "/content/ai/runs/$run/last.pt" "$tmp/last.pt" >/dev/null 2>&1 && mv "$tmp/last.pt" "$runs/$run/last.pt" || true
  case $state in *ENDED*) echo "$state"; tail -3 "$runs/$run/log.txt"; exit 0;; esac
done
echo "lost the session; run this again to go on"; exit 1
