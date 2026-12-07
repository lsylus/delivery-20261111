"""Compose the 5090 Agent page with the verified standalone version provider.

The new page/robot/files stay intact. Native DSH keeps owning authentication,
plugin management and its listener. This does not configure a central database.
"""
import argparse
import copy
import hashlib
import io
import json
from pathlib import Path
import tarfile

PREFIX = "package/node_modules/@deepseek-ai/dsh-custom-workspace-versions/"
SUPPORT = "package/node_modules/@deepseek-ai/dsh-custom-support/"
PRIVATE_SUPPORT = PREFIX + "node_modules/@deepseek-ai/dsh-custom-support/"
VERSION = "0.2.0-rc.2.lbk.3"
NATIVE_ACCOUNT_ROUTE = """
    // This composition uses the existing native admission check, not a gateway account.
    ctx.effect(() => ctx.webServer.register({
        kind: "exact",
        path: "/api/custom-agent/native-account",
        handler: (req, res) => {
            const rejection = admission.requestRejection(req);
            if (rejection !== undefined) return json(res, rejection, "Authentication or origin check failed");
            if (req.method !== "GET") return json(res, 405, "Method not allowed");
            res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
            res.end(JSON.stringify({ authenticated: true, userId: localUserInfo().username, nativeMode: true }));
        },
    }));
"""
OLD_CLEAR = "clearWorkspace: () => ctx.uiWorkspace.clearSelection(),"
NEW_CLEAR = """clearWorkspace: () => {
                        const navigation = ctx.uiWorkspace;
                        if (typeof navigation.clearSelection === "function") navigation.clearSelection();
                        else if (typeof navigation.clearMain === "function") navigation.clearMain();
                        else throw new Error("This DSH host cannot clear the current workspace selection");
                    },"""
PATCH = """# Standalone local composition: native DSH retains its listener and login.
- id: ui-sidebar-documentpreview
  disabled: true
- insert:
    - id: custom-document-preview
      name: ./node_modules/@deepseek-ai/dsh-client-ui-sidebar-documentpreview/lib/index.js
    - id: custom-agent-page
      name: ./lib/index.js
    - id: custom-agent-robot
      name: ./node_modules/@deepseek-ai/dsh-custom-agent-robot/lib/index.js
    - id: custom-account-settings
      name: ./node_modules/@deepseek-ai/dsh-custom-account-settings/lib/index.js
      disabled: true
    - id: custom-workspace-versions
      inject: [sessionController]
      name: ./node_modules/@deepseek-ai/dsh-custom-workspace-versions/lib/index.js
      config:
        useOperatorSettings: true
    - id: custom-agent-files
      name: ./node_modules/@deepseek-ai/dsh-custom-agent-files/lib/index.js
    - id: custom-accounts
      inject: [webServer]
      name: ./node_modules/@deepseek-ai/dsh-custom-auth/lib/index.mjs
      disabled: true
"""


def write_member(out, member, data):
    member.size = len(data)
    out.addfile(member, io.BytesIO(data))


def build(source, legacy, destination):
    destination.mkdir(parents=True, exist_ok=True)
    path = destination / ("deepseek-ai-dsh-custom-agent-page-" + VERSION + ".tgz")
    retained = 0
    added = set()
    with tarfile.open(source, "r:gz") as current, tarfile.open(legacy, "r:gz") as previous, tarfile.open(path, "w:gz") as out:
        for member in current:
            if member.name.startswith(PREFIX) or member.name == PREFIX.rstrip("/"):
                continue
            stream = current.extractfile(member) if member.isfile() else None
            if member.name == "package/package.json":
                manifest = json.load(stream)
                if manifest["name"] != "@deepseek-ai/dsh-custom-agent-page" or manifest["version"] != "0.2.0-rc.2":
                    raise ValueError("Expected original 5090 Agent rc.2 archive")
                manifest["version"] = VERSION
                write_member(out, member, (json.dumps(manifest, ensure_ascii=False, indent=2) + "\n").encode())
            elif member.name == "package/install.patch.yml":
                write_member(out, member, PATCH.encode())
            elif member.name == "package/lib/index.js":
                text = stream.read().decode("utf-8")
                lines = text.splitlines()
                matches = [i for i, line in enumerate(lines) if "ctx.webServer.tapIndex" in line]
                if len(matches) != 1:
                    raise ValueError("Expected the new Agent document hook")
                lines[matches[0]] = "\tctx.effect(() => ctx.webServer.tapIndex(html => html));"
                text = 'import { userInfo as localUserInfo } from "node:os";\n' + "\n".join(lines) + "\n"
                anchor = "\tconst lifetime = new AbortController();"
                if text.count(anchor) != 1:
                    raise ValueError("Expected one authenticated Host scope")
                text = text.replace(anchor, NATIVE_ACCOUNT_ROUTE + anchor)
                write_member(out, member, text.encode())
            elif member.name == "package/lib/client.js":
                text = stream.read().decode("utf-8")
                account_call = 'fetch("/api/auth/me",'
                guard = 'if (location.pathname !== "/agent" && location.pathname !== "/agent/") {\n\t\t\t\tlocation.replace("/login");\n\t\t\t\treturn;\n\t\t\t}'
                if text.count(account_call) != 1 or text.count(guard) != 1:
                    raise ValueError("Expected the new account load and route guard")
                text = text.replace(account_call, 'fetch("/api/custom-agent/native-account",')
                text = text.replace(guard, 'if (location.pathname !== "/agent" && location.pathname !== "/agent/") return;')
                failure = 'if (!controller.signal.aborted) location.replace("/login");'
                logout_control = ('\t' * 6 + '/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {\n'
                                  + '\t' * 7 + 'type: "button",\n'
                                  + '\t' * 7 + 'className: "agent-account-logout",')
                if text.count(failure) != 1 or text.count(logout_control) != 1:
                    raise ValueError("Expected one account fallback and gateway logout control")
                # Reauthentication belongs to the native root page. The standalone
                # composition has no gateway sign-out or password-management API.
                text = text.replace(failure, 'if (!controller.signal.aborted) location.replace("/");')
                text = text.replace(logout_control, logout_control.replace('/* @__PURE__ */', 'false && /* @__PURE__ */', 1))
                write_member(out, member, text.encode())
            else:
                out.addfile(member, stream)
        for member in previous:
            if member.name.startswith(PREFIX):
                stream = previous.extractfile(member) if member.isfile() else None
                if member.name == PREFIX + "lib/client.js":
                    text = stream.read().decode("utf-8")
                    if text.count(OLD_CLEAR) != 1:
                        raise ValueError("Expected the original verified standalone provider")
                    write_member(out, member, text.replace(OLD_CLEAR, NEW_CLEAR).encode())
                else:
                    out.addfile(member, stream)
                added.add(member.name)
                retained += int(member.isfile())
        # The legacy provider must keep its own pure support helpers, including
        # standalone account-path resolution, rather than importing the new ones.
        if not any(name.startswith(PRIVATE_SUPPORT) for name in added):
            for member in previous:
                if member.name.startswith(SUPPORT):
                    stream = previous.extractfile(member) if member.isfile() else None
                    member = copy.copy(member)
                    member.name = PRIVATE_SUPPORT + member.name[len(SUPPORT):]
                    out.addfile(member, stream)
        note = (
            "Local standalone compatibility composition. Agent page, robot and file provider "
            "come from the 2026-10-14 5090 archive. Workspace Versions and its private support "
            "helpers come from the verified 2026-10-08 archive, with the clearMain fallback. "
            "Native DSH retains authentication, plugin management and the HTTP listener. "
            "The Agent account-name adapter checks native admission before returning the OS user; "
            "it does not create gateway accounts or change native authentication permissions. "
            "Gateway-only sign-out and password settings are hidden or disabled; "
            "account reauthentication returns to the native root page. "
            "The central PostgreSQL/CAD deployment is not configured by this archive.\n"
        ).encode()
        info = tarfile.TarInfo("package/LOCAL-COMPATIBILITY.md")
        info.mode = 0o644
        write_member(out, info, note)
    if retained == 0:
        raise ValueError("Legacy provider was not present in the supplied archive")
    digest = hashlib.sha256(path.read_bytes()).hexdigest()
    final = destination / ("deepseek-ai-dsh-custom-agent-page-" + VERSION + "-" + digest[:16] + ".tgz")
    path.replace(final)
    record = {
        "version": VERSION,
        "localCompatibilityComposition": True,
        "source": str(source.resolve()),
        "sourceSha256": hashlib.sha256(source.read_bytes()).hexdigest(),
        "legacyProviderSource": str(legacy.resolve()),
        "legacyProviderSha256": hashlib.sha256(legacy.read_bytes()).hexdigest(),
        "retainedLegacyFiles": retained,
        "output": str(final.resolve()),
        "sha256": digest,
        "reason": "Preserve standalone native sessions and local versions without introducing central account/database requirements.",
        "modifiedCurrentFiles": ["package/package.json", "package/install.patch.yml", "package/lib/index.js", "package/lib/client.js"],
    }
    final.with_suffix(".json").write_text(json.dumps(record, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(record, ensure_ascii=False, indent=2))
    return final


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("legacy", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    build(args.source, args.legacy, args.destination)
