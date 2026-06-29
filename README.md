# 大绿婶 Auntie Green

Auntie Green（大绿婶）是一个 Codex/Hermes Skill 加本地网页工作台，用来串起小红书爆款笔记的只读采集、AI 分析和本地资料沉淀。

它不是自研爬虫，也不负责发帖、评论、点赞或收藏。真实小红书数据访问依赖 Agent Reach / OpenCLI / Chrome 登录态；大绿婶只负责把只读采集到的笔记、评论、素材和 AI 分析结果整理成本地资料，并通过本地网页查看和管理。

它主要做三件事：

1. 找笔记：按关键词找到值得参考的小红书爆款图文或视频笔记。
2. AI 分析笔记：分析封面/图片、标题正文、评论需求、视频转写和爆点逻辑。
3. 沉淀到知识库：把笔记内容、素材、评论和分析结果整理成本地资料，供网页工作台、Obsidian 或后续知识库调用。

## 项目结构

```text
skills/da-lv-shen/      Codex/Hermes Skill 母版
public/                 本地网页工作台前端
server.js               本地网页工作台服务
scripts/                发布打包脚本
tests/                  Skill 与网页工作台测试
data/                   本地运行资料库，git 忽略，不进入仓库
dist/                   本地生成的安装包，git 忽略
```

## 安装

如果只是使用 Skill，可以直接下载仓库里的 `skills/da-lv-shen/` 目录，放到 Codex 或 Hermes 的 Skills 目录。

也可以在本地重新打包：

```bash
npm run package:skill
```

生成结果是 `dist/da-lv-shen-skill.zip`。压缩包解压后得到 `da-lv-shen/`，把它放到 Codex 或 Hermes 的 Skills 目录即可。

## 本地网页工作台

下载整个仓库后，可以启动网页工作台：

```bash
npm run dev
```

默认访问：

```text
http://localhost:3333
```

Skill 不会自动弹出浏览器窗口；需要先启动网页工作台，再在浏览器打开上面的地址。网页工作台读取本机 `data/` 资料库，`data/` 不进入 GitHub。

## 开发者使用

不需要 `npm install`。当前服务和验证脚本只使用 Node.js 和 Python 标准库。

运行检查：

```bash
npm run check
npm test
PYTHONPATH=skills/da-lv-shen python3 -m unittest discover -s skills/da-lv-shen/tests -p 'test_*.py' -v
```

## 本地运行数据

`data/` 是本机资料库，保存真实抓取结果、素材、评论快照和任务记录。它属于本地运行数据，不进入 git。

可提交到仓库的是：

- `skills/da-lv-shen/examples/analysis-config.default.json`
- `skills/da-lv-shen/examples/sample-notes.json`
- `skills/da-lv-shen/examples/sample-tasks.json`

真实运行时把密钥写入 `<libraryRoot>/secrets.local.json`。不要把真实抓取数据、原始素材、评论快照或密钥提交到 GitHub。

## 重新打包

每次修改 `skills/da-lv-shen/` 母版后，都要重新生成用户安装包：

```bash
npm run package:skill
```

生成结果在 `dist/da-lv-shen-skill.zip`。`dist/` 是本地构建产物，默认不进入 git。

不要把 secrets、本地原始数据、缓存、`.git`、`node_modules`、`__pycache__` 打进安装包。

## 运行时依赖

真实小红书抓取依赖 Agent Reach / OpenCLI / 浏览器登录态。项目代码只做只读抓取流程，不执行小红书发帖、评论、点赞或收藏。
