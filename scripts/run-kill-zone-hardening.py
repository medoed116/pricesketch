"""Независимые процессы до/после, три повтора; путь вывода задаётся аргументом."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

bun = os.environ.get('BUN_BIN') or shutil.which('bun')
if not bun:
    raise SystemExit('Bun is required')
output = Path(sys.argv[1] if len(sys.argv) > 1 else 'work/kill-zones-hardening.jsonl')
output.parent.mkdir(parents=True, exist_ok=True)
with output.open('w') as stream:
    for scenario in ['minute', 'coarse', 'narrow64', 'broad64']:
        for count in [500, 1000, 2000, 3264, 5000, 50000]:
            pair = []
            for mode in ['before', 'after']:
                completed = subprocess.run([bun, 'scripts/benchmark-kill-zones-hardening.ts', mode, str(count), scenario], capture_output=True, text=True, timeout=180, check=True)
                record = json.loads(completed.stdout)
                pair.append(record)
                stream.write(json.dumps(record, separators=(',', ':')) + '\n')
                stream.flush()
            if all(r['status'] == 'ok' for r in pair):
                hashes = [{run['sha256'] for run in r['runs']} for r in pair]
                if len(hashes[0]) != 1 or hashes[0] != hashes[1]:
                    raise RuntimeError(f'Full-history mismatch: {scenario}/{count}')
