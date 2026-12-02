#!/usr/bin/env python3
"""Check Android XML syntax and duplicate value resources without an SDK."""
from pathlib import Path
import xml.etree.ElementTree as ET

root = Path(__file__).resolve().parents[1] / 'app/src/main/res'
seen = {}
for path in sorted(root.rglob('*.xml')):
    document = ET.parse(path).getroot()
    if not path.parent.name.startswith('values'):
        continue
    for resource in document:
        name = resource.get('name')
        if not name:
            continue
        kind = resource.get('type', resource.tag)
        key = (path.parent.name, kind, name)
        if key in seen:
            raise SystemExit(f'Duplicate resource {key}: {seen[key]} and {path}')
        seen[key] = path
print(f'Android resource checks passed ({len(seen)} named resources).')
