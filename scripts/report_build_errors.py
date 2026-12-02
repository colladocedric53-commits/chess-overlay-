"""Expose build/test diagnostics through GitHub annotations when log downloads fail."""
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

def report(message):
    escaped = message.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    print(f'::error::{escaped}', flush=True)

for line in Path(sys.argv[1]).read_text(errors='replace').splitlines():
    if line.startswith('e: ') or ' FAILED' in line or line.startswith('Caused by:'):
        report(line[:3000])
for path in Path('app/build/test-results').rglob('TEST-*.xml'):
    for case in ET.parse(path).iter('testcase'):
        for failure in case.findall('failure') + case.findall('error'):
            report(f"{case.get('classname')}.{case.get('name')}: {failure.get('message', '')}\n{(failure.text or '')[:4000]}")
