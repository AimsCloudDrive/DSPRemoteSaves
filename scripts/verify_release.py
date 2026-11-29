#!/usr/bin/env python3
"""发布前校验：按 Thunderstore 的规则检查打包产物。

用法：
    python scripts/verify_release.py                     # 校验 manifest 里当前版本
    python scripts/verify_release.py 2.2.1               # 校验指定版本

检查项：
    1. zip 根目录有 manifest.json / icon.png / README.md
    2. manifest 字段完整、name 合法、版本号语义化
    3. icon.png 为 256×256
    4. 包内 dll 与 bin/Release 的产物一致，且含对应版本串
    5. 没有 pdb / 源码等冗余文件
    6. 依赖格式为 所有者-包名-版本
"""

import hashlib
import json
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DLL = os.path.join(ROOT, "bin", "Release", "DSPRemoteSaves.dll")

problems = []


def check(label, ok, detail=""):
    mark = "OK  " if ok else "FAIL"
    print(f"  [{mark}] {label}" + (f"  {detail}" if detail else ""))
    if not ok:
        problems.append(label)


def main():
    manifest_path = os.path.join(ROOT, "manifest.json")
    # Thunderstore 按 UTF-8 读取 manifest：禁止 BOM 与 GBK 等编码
    with open(manifest_path, "rb") as fh:
        manifest_raw = fh.read()
    if manifest_raw.startswith(b"\xef\xbb\xbf"):
        print("manifest.json 不能带 UTF-8 BOM")
        raise SystemExit(1)
    try:
        manifest_raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        print(f"manifest.json 必须是 UTF-8 无 BOM 编码：{exc}")
        raise SystemExit(1)
    manifest = json.loads(manifest_raw.decode("utf-8"))

    version = sys.argv[1] if len(sys.argv) > 1 else manifest["version_number"]
    name = manifest["name"]
    zip_path = os.path.join(ROOT, "bin", "dist", "thunderstore", f"{name}-{version}.zip")

    if not os.path.exists(zip_path):
        print(f"找不到发布包：{zip_path}\n先执行 python scripts/pack_release.py")
        raise SystemExit(1)

    zf = zipfile.ZipFile(zip_path)
    names = zf.namelist()
    print(f"校验 {os.path.relpath(zip_path, ROOT)}")

    print("\n[1] 必需文件")
    for req in ("manifest.json", "icon.png", "README.md"):
        check(req, req in names)

    print("\n[2] manifest")
    for key in ("name", "version_number", "website_url", "description", "dependencies"):
        check(key, bool(manifest.get(key)))
    check("name 仅字母数字下划线", bool(re.fullmatch(r"[A-Za-z0-9_]+", name)))
    check("版本号为 x.y.z", bool(re.fullmatch(r"\d+\.\d+\.\d+", version)), version)
    deps = manifest.get("dependencies") or []
    bad_deps = [d for d in deps if not re.fullmatch(r"[A-Za-z0-9_]+-[A-Za-z0-9_]+-\d+\.\d+\.\d+", d)]
    check("依赖格式 所有者-包名-版本", not bad_deps, str(deps))

    print("\n[3] 图标")
    blob = zf.read("icon.png")
    w = int.from_bytes(blob[16:20], "big")
    h = int.from_bytes(blob[20:24], "big")
    check("256×256", (w, h) == (256, 256), f"{w}x{h}")

    print("\n[4] dll")
    arc = f"BepInEx/plugins/{name}/{name}.dll"
    if arc not in names:
        check("dll 位于 BepInEx/plugins/", False, arc)
    else:
        check("dll 位于 BepInEx/plugins/", True)
        in_zip = zf.read(arc)
        disk = open(DLL, "rb").read()
        check("与 bin/Release 产物一致",
              hashlib.sha256(in_zip).hexdigest() == hashlib.sha256(disk).hexdigest())
        check("含版本串", version.encode("utf-16-le") in in_zip, version)

    print("\n[5] 冗余文件")
    junk = [n for n in names if n.endswith((".pdb", ".cs", ".config")) or "node_modules" in n]
    check("无 pdb / 源码 / 依赖目录", not junk, str(junk))

    print("\n[6] 体积")
    raw = sum(i.file_size for i in zf.infolist())
    print(f"  解压 {raw // 1024} KB / 压缩 {os.path.getsize(zip_path) // 1024} KB")

    print()
    if problems:
        print(f"有 {len(problems)} 项未通过，先修复再上传。")
        raise SystemExit(1)
    print("全部通过，可以上传。")


if __name__ == "__main__":
    main()
