"""Only materialize the five flat pilot files, with no overwrite of different inputs."""
import hashlib
from pathlib import Path
import stat
import sys
import zipfile

root = Path("data/pilot")
root.mkdir(parents=True, exist_ok=True)
if root.resolve() != Path.cwd().resolve() / root:
    sys.exit("Refusing redirected pilot directory")
expected = {"README.md", "client_brief.md", "kickoff_transcript.md",
            "ndr_events.jsonl", "sample_conversations.jsonl"}
source = Path(sys.argv[1])
if source.stat().st_size > 32_000_000:
    sys.exit("Oversized archive")
with zipfile.ZipFile(source) as archive:
    entries = archive.infolist()
    if len(entries) != len(expected) or {i.orig_filename for i in entries} != expected:
        sys.exit("Unexpected, duplicate or unsafe archive paths")
    files = {}
    for i in entries:
        if (i.file_size > 16_000_000 or i.flag_bits & 1 or i.external_attr & 0x400 or
                stat.S_IFMT(i.external_attr >> 16) not in (0, stat.S_IFREG)):
            sys.exit("Unsafe archive entry")
        dest = root / i.filename
        content = archive.read(i)
        if dest.is_symlink() or dest.exists() and dest.read_bytes() != content:
            sys.exit("Conflicting pilot file. Use a clean ignored directory")
        files[dest] = content
    for dest, content in files.items():
        if not dest.exists():
            with dest.open("xb") as out:
                out.write(content)
print("ZIP SHA256", hashlib.sha256(source.read_bytes()).hexdigest())
