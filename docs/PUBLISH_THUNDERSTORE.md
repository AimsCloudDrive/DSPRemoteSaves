# 发布到 Thunderstore（DSP 模组网）

r2modman 的模组来源就是 Thunderstore，所以发布到那里之后，玩家在 r2modman 里搜名字就能装。

> **先看这一条**：本插件不自带后端，必须连接一台 `acc-server` 才能用。
> 普通玩家装上只会看到「未配置服务器地址」。发布前请在 README 顶部用中英双语写清
> 「需要自建/自有服务端」，否则大概率收到「装上没用」的评价甚至举报。
> 如果只是自己和小圈子用，更推荐直接发 GitHub Release 或私人链接。

## 一、包里需要什么

Thunderstore 对包结构有硬性要求，根目录必须同时有 `manifest.json`、`icon.png`、`README.md`。

```
DSPRemoteSaves-2.2.0.zip
├── manifest.json
├── icon.png                     256×256 PNG
├── README.md                    会被渲染成商店页正文
├── CHANGELOG.md                 可选，但建议带
└── BepInEx/plugins/DSPRemoteSaves/DSPRemoteSaves.dll
```

仓库里这些已经准备好了：

| 文件 | 说明 |
|---|---|
| `manifest.json` | 版本 2.2.0，依赖 `xiaoye97-BepInEx-5.4.17` |
| `icon.png` | 256×256，从现有素材裁切生成 |
| `CHANGELOG.md` | 2.2.0 / 2.1.1 / 1.0.0 三段 |
| `scripts/pack_release.py` | 一键打包，顺带校验 manifest、图标尺寸、版本一致性 |

重新打包：

```bash
dotnet build DSPRemoteSaves.csproj -t:Rebuild -c Release \
  -p:BepInExCoreDir="M:\projects\DSPRemoteSaves\bin\Debug" \
  -p:ManagedDir="Z:\SteamLibrary\steamapps\common\Dyson Sphere Program\DSPGAME_Data\Managed"

python scripts/pack_release.py          # 版本号取自 manifest.json
python scripts/pack_release.py 2.2.1    # 指定版本，会同步写回 manifest

python scripts/verify_release.py        # 上传前校验（必需文件/字段/图标/dll 一致性/冗余）
```

产物在 `bin/dist/thunderstore/`。`verify_release.py` 会按 Thunderstore 规则逐项检查，
有任何一项不通过就直接退出码 1，适合接进 CI 或提交钩子。

## 二、manifest 关键字段

```json
{
  "name": "DSPRemoteSaves",
  "version_number": "2.2.0",
  "website_url": "https://github.com/AimsCloudDrive/DSPRemoteSaves",
  "description": "...",
  "dependencies": ["xiaoye97-BepInEx-5.4.17"]
}
```

- `name`：只能字母数字下划线，**发布后不能改**（改了等于发新包）
- `version_number`：严格的 `主.次.修订`，**每次上传必须比上次大**，重复会被拒绝
- `dependencies`：`所有者-包名-版本`。DSP 社区的基础框架是 **`xiaoye97-BepInEx`**（5.4.17，626 个 mod 依赖它）。
  注意：网上常见的 `BepInEx-BepInExPack` 在 DSP 社区**不存在**，写它会解析失败
- `description`：会显示在列表卡片上，建议中英各一句

## 三、首次发布

1. **登录**：打开 <https://thunderstore.io>，用 GitHub 账号授权登录（没有独立注册入口）。
2. **建 Team**：右上角头像 → `Teams` → `Create Team`。Team 名就是命名空间，例如 `AimsCloudDrive`，
   最终包全名会变成 `AimsCloudDrive-DSPRemoteSaves`。
3. **上传**：进入 Team 页 → `Upload Package`：
   - Community 选 **Dyson Sphere Program**
   - 上传 `bin/dist/thunderstore/DSPRemoteSaves-2.2.0.zip`
   - 勾选分类（建议：`Quality of Life`、`Tools`）
   - 提交
4. **等待过审**：Thunderstore 有自动审核 + 人工抽检，通常几分钟到几小时。页面上能看到 `Processing` → `Published`。
5. **验证**：发布后在 r2modman 的 Online 列表里搜 `DSPRemoteSaves`，能装、能启动即成功。

## 四、后续更新版本

1. 改代码 → `Panel`/`AssemblyInfo` 里的版本号同步改（`DSPRemoteSaves.VERSION`、`AssemblyVersion`、`.csproj` 的 `<Version>`）
2. `python scripts/pack_release.py <新版本>`
3. Team 页 → `Upload Package`，传新 zip；版本号相同会被直接拒绝

建议同时维护 `CHANGELOG.md`，商店页有对应标签页。

## 五、命令行 / CI 上传（可选）

```bash
dotnet tool install -g tcli

# 在 Team 设置里创建 Service Account → 拿 token
tcli publish \
  --repository https://thunderstore.io \
  --file bin/dist/thunderstore/DSPRemoteSaves-2.2.0.zip \
  --token <你的token>
```

token 相当于账号密码，别提交进仓库（`.gitignore` 里加 `*.token` 或用环境变量）。

## 六、容易踩的坑

| 现象 | 原因 |
|---|---|
| 上传报 `Invalid version format` | 版本号写成了 `v2.2.0` 或 `2.2`，必须是三段纯数字 |
| 上传报 `Package already exists` | 同版本号重复上传，必须递增 |
| 装完游戏里没反应 | zip 里 dll 直接躺在根目录，没放 `BepInEx/plugins/` 下 |
| 商店页图片不显示 | README 里用了本地路径图片，需换成外链 URL |
| 依赖解析失败 | `dependencies` 写了不存在的包名（DSP 用 `xiaoye97-BepInEx`） |
| 玩家反馈「面板打不开」 | 没配服务器地址 / 没装 BepInEx，请在 README 的安装步骤里写清 |
| 图标模糊 | 原图非正方形被拉伸，必须先用 256×256 正方形素材 |

## 七、备选渠道

- **Nexus Mods**（<https://www.nexusmods.com/dysonsphereprogram>）：手动上传，无 manifest 要求，但玩家需手动解压，且免费账号有下载限速。
- **GitHub Releases**：最省事，适合内测和熟人分发。把 `pack_release.py` 生成的 zip 直接挂上去即可。

## 八、发布前自检清单

- [ ] README 顶部写明了「需要自建服务端」，中英双语
- [ ] `manifest.json` 的版本号 = DLL 内 `VERSION` = `AssemblyVersion`
- [ ] `icon.png` 是 256×256
- [ ] zip 内 dll 路径为 `BepInEx/plugins/DSPRemoteSaves/DSPRemoteSaves.dll`
- [ ] 在干净环境（新建 r2modman profile）装一次，能启动、F8 能开面板
- [ ] `CHANGELOG.md` 已更新
- [ ] `python scripts/verify_release.py` 全部通过

前五项里除了「干净环境实测」，其余都由 `verify_release.py` 自动覆盖。
