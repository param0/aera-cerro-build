#!/bin/sh
cd "$(dirname "$0")" || exit 1
if [ ! -f installer/run.py ]; then
    echo "Missing installer/run.py. Unpack the full archive from https://github.com/param0/aera-cerro-build"
    exit 1
fi
for py in python3 python3.14 python3.13 python3.12 python3.11 python3.10 python3.9 python; do
    if command -v "$py" >/dev/null 2>&1 && "$py" -c 'import sys; sys.exit(sys.version_info < (3, 9))' 2>/dev/null; then
        exec "$py" installer/run.py "$@"
    fi
done
echo "Python 3.9+ is required (install python3 or from python.org)."
exit 1
