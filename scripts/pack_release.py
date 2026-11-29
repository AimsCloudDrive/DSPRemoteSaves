#!/usr/bin/env python3
"""打 Thunderstore 发布包。

用法：
    python scripts/pack_release.py            # 版本号取自 manifest.json
    python scripts/pack_release.py 2.2.1      # 临时指定版本（会同步写回 manifest.json）

产物：bin/dist/thunderstore/DSPRemoteSaves-<version>.zip

包结构（Thunderstore 规定根目录必须有 manifest.json / icon.png / README.md）：
    manifest.json
    icon.png
    README.md
    CHANGELOG.md
    BepInEx/plugins/DSPRemoteSaves/DSPRemoteSaves.dll
"""

import json
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MANIFEST = os.path.join(ROOT, "manifest.json")
DLL = os.path.join(ROOT, "bin", "Release", "DSPRemoteSaves.dll")
OUT_DIR = os.path.join(ROOT, "bin", "dist", "thunderstore")


def fail(message):
    print("错误: " + message)
    raise SystemExit(1)


def png_size(path):
    with open(path, "rb") as fh:
        head = fh.read(33)
    if head[:8] != b"\x89PNG\r\n\x1a\n":
        return None
    return int.from_bytes(head[16:20], "big"), int.from_bytes(head[20:24], "big")


def main():
    if not os.path.exists(MANIFEST):
        fail("缺少 manifest.json")
    # Thunderstore 按 UTF-8 读取 manifest：禁止 BOM 与 GBK 等编码
    with open(MANIFEST, "rb") as fh:
        raw = fh.read()
    if raw.startswith(b"\xef\xbb\xbf"):
        fail("manifest.json 不能带 UTF-8 BOM")
    try:
        raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        fail(f"manifest.json 必须是 UTF-8 无 BOM 编码：{exc}")
    manifest = json.loads(raw.decode("utf-8"))

    # 允许用命令行覆盖版本号，并写回 manifest（免得上传后版本对不上）
    if len(sys.argv) > 1:
        version = sys.argv[1]
        if not re.fullmatch(r"\d+\.\d+\.\d+", version):
            fail("版本号必须形如 1.2.3（Thunderstore 只接受语义化版本）")
        manifest["version_number"] = version
        with open(MANIFEST, "w", encoding="utf-8", newline="\n") as fh:
            json.dump(manifest, fh, ensure_ascii=False, indent=2)
            fh.write("\n")

    version = manifest["version_number"]
    name = manifest["name"]

    if not re.fullmatch(r"[A-Za-z0-9_]+", name):
        fail("manifest 的 name 只能包含字母、数字、下划线")

    icon = os.path.join(ROOT, "icon.png")
    if not os.path.exists(icon):
        fail("缺少 icon.png")
    size = png_size(icon)
    if size != (256, 256):
        fail(f"icon.png 必须是 256x256，当前为 {size}")

    readme = os.path.join(ROOT, "README.md")
    if not os.path.exists(readme):
        fail("缺少 README.md")

    if not os.path.exists(DLL):
        fail("缺少 bin/Release/DSPRemoteSaves.dll，请先执行 dotnet build -c Release")

    # dll 里的版本号要和 manifest 一致，否则游戏内日志和商店页会对不上
    with open(DLL, "rb") as fh:
        blob = fh.read()
    if version.encode("utf-16-le") not in blob and version.encode() not in blob:
        print(f"警告: DLL 内未找到版本串 {version}，请确认已用当前源码重新编译")

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, f"{name}-{version}.zip")

    entries = [
        (MANIFEST, "manifest.json"),
        (icon, "icon.png"),
        (readme, "README.md"),
        (os.path.join(ROOT, "CHANGELOG.md"), "CHANGELOG.md"),
        (DLL, f"BepInEx/plugins/{name}/{name}.dll"),
    ]

    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for src, arc in entries:
            if os.path.exists(src):
                zf.write(src, arc)
            elif arc == "CHANGELOG.md":
                print("提示: 没有 CHANGELOG.md，跳过")

    print(f"已生成 {out}（{os.path.getsize(out) // 1024} KB）")
    print("包内结构：")
    with zipfile.ZipFile(out) as zf:
        for info in zf.infolist():
            print(f"  {info.filename:<52} {info.file_size:>8} B")


if __name__ == "__main__":
    main()
