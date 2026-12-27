#!/usr/bin/env python3
"""Show the emails the development server "sent": they go to its log, codes included.

python3 tools/emails.py [address]
"""

import json
import subprocess
import sys

wanted = sys.argv[1] if len(sys.argv) > 1 else None
logs = subprocess.run(
    ["docker", "compose", "logs", "--no-log-prefix", "api"],
    check=True,
    capture_output=True,
    encoding="utf-8",
).stdout
found = False
for line in logs.splitlines():
    try:
        entry = json.loads(line)
    except ValueError:
        continue
    if not isinstance(entry, dict) or "email_body" not in entry:
        continue
    if wanted and entry["to"] != wanted:
        continue
    found = True
    print(f"{'-' * 60}\nZa: {entry['to']}\n\n{entry['email_body']}\n")
if not found:
    print("Nema poslatih poruka.")
