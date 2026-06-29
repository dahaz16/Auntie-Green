# 大绿婶安装与同步

## 母版目录

```text
<projectRoot>/skills/da-lv-shen/
```

## Codex 同步

```bash
mkdir -p "$HOME/.codex/skills"
rsync -a --delete \
  --exclude "__pycache__/" \
  --exclude "*.pyc" \
  "<projectRoot>/skills/da-lv-shen/" \
  "$HOME/.codex/skills/da-lv-shen/"
```

验证：

```bash
test -f "$HOME/.codex/skills/da-lv-shen/SKILL.md" && echo "Codex skill synced"
```

## Hermes 同步

把母版目录同步到 Hermes 当前识别的 skill 目录。若 Hermes 提供专用安装命令，优先使用 Hermes 的命令；否则使用 `rsync`。

## 用户安装包

面向普通用户交付时，不直接发送整个工程项目；只发送 Skill 安装包。

推荐发布产物：

```text
dist/da-lv-shen-skill.zip
```

压缩包解压后应得到：

```text
da-lv-shen/
  SKILL.md
  agents/
  references/
  scripts/
  examples/
```

用户把整个 `da-lv-shen/` 文件夹放入 Codex 或 Hermes 的 Skills 目录后即可使用。若提供 macOS 双击安装脚本，也应以同一压缩包为来源，把 `da-lv-shen/` 复制到目标 Skills 目录。

## 发布打包规则

每次修改母版目录后，都必须重新打包用户安装包。

```bash
npm run package:skill
```

发布前检查：

1. 先改母版目录，不直接改 Codex/Hermes 副本。
2. 重新生成 `dist/da-lv-shen-skill.zip`。
3. 解压检查压缩包根目录必须是 `da-lv-shen/`。
4. 确认压缩包内包含 `SKILL.md`、`agents/`、`references/`、`scripts/`、`examples/`。
5. 不把本地数据、secrets、缓存、`.git`、`node_modules`、`__pycache__` 打进安装包。

## 同步规则

先改母版，再同步副本。不要在 Codex/Hermes 副本里直接改内容。
