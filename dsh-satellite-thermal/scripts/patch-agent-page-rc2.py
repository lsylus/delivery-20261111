"""Repack the supplied rc.2 Agent bundle for the installed DSH navigation API.

Only the top-level version and one bundled workspace navigation callback change.
The original archive is kept intact. No DSH core or profile file is modified.
"""
import argparse
import hashlib
import io
import json
from pathlib import Path
import tarfile


TARGET = "package/node_modules/@deepseek-ai/dsh-custom-workspace-versions/lib/client.js"
OLD = "clearWorkspace: () => ctx.uiWorkspace.clearSelection(),"
NEW = """clearWorkspace: () => {
                        const navigation = ctx.uiWorkspace;
                        if (typeof navigation.clearSelection === "function") navigation.clearSelection();
                        else if (typeof navigation.clearMain === "function") navigation.clearMain();
                        else throw new Error("This DSH host cannot clear the current workspace selection");
                    },"""
VERSION = "0.2.0-rc.2.lbk.1"


def repack(source: Path, destination: Path) -> Path:
    destination.mkdir(parents=True, exist_ok=True)
    temporary = destination / f"deepseek-ai-dsh-custom-agent-page-{VERSION}.tgz"
    changed = []
    with tarfile.open(source, "r:gz") as original, tarfile.open(temporary, "w:gz") as updated:
        for member in original:
            stream = original.extractfile(member) if member.isfile() else None
            if member.name == TARGET:
                content = stream.read().decode("utf-8")
                if content.count(OLD) != 1:
                    raise ValueError("Expected exactly one rc.2 clearSelection callback")
                data = content.replace(OLD, NEW).encode("utf-8")
                member.size = len(data)
                stream = io.BytesIO(data)
                changed.append(member.name)
            elif member.name == "package/package.json":
                manifest = json.load(stream)
                if manifest["name"] != "@deepseek-ai/dsh-custom-agent-page" or manifest["version"] != "0.2.0-rc.2":
                    raise ValueError("Expected the supplied Agent Page 0.2.0-rc.2 bundle")
                manifest["version"] = VERSION
                data = (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
                member.size = len(data)
                stream = io.BytesIO(data)
                changed.append(member.name)
            updated.addfile(member, stream)
    if len(changed) != 2:
        raise ValueError("The supplied bundle did not contain both required files")
    digest = hashlib.sha256(temporary.read_bytes()).hexdigest()
    final = destination / f"deepseek-ai-dsh-custom-agent-page-{VERSION}-{digest[:16]}.tgz"
    temporary.replace(final)
    record = {
        "source": str(source.resolve()),
        "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "output": str(final.resolve()),
        "sha256": digest,
        "version": VERSION,
        "changedFiles": changed,
        "reason": "The installed rc.2 host exposes clearMain rather than clearSelection. Both release the main Session reference before clearing navigation.",
    }
    final.with_suffix(".json").write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(record, ensure_ascii=False, indent=2))
    return final


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    if args.source.resolve().parent != args.destination.resolve() and args.destination.exists() and not args.destination.is_dir():
        parser.error("Destination must be a directory")
    repack(args.source, args.destination)
