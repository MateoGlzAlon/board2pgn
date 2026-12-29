#!/bin/sh
# upload.sh <file> <session>: sends a big file to /content of a Colab session in parts, as one request ends after 30 s.
set -eu
name=$(basename "$1"); parts=$(mktemp -d); trap 'rm -r "$parts"' EXIT
split -b 30000000 -a 3 "$1" "$parts/$name."
for p in "$parts"/*; do
  for try in 1 2 3 4 5; do
    colab upload -s "$2" "$p" "/content/$(basename "$p")" >/dev/null 2>&1 && break
    [ $try = 5 ] && { echo "failed: $p"; exit 1; }
    sleep 5
  done
done
cat > "$parts/join.py" <<P
import glob, hashlib, os
h = hashlib.sha1()
with open('/content/$name', 'wb') as out:
    for p in sorted(glob.glob('/content/$name.???')):
        b = open(p, 'rb').read(); h.update(b); out.write(b); os.remove(p)
assert h.hexdigest() == '$(shasum "$1" | cut -d' ' -f1)', 'the file arrived broken'
print('$name arrived whole')
P
colab exec -s "$2" -f "$parts/join.py"
