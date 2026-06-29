# Agent Reach / OpenCLI 小红书协议

## 环境检查

任务开始前运行：

```bash
agent-reach doctor --json
opencli doctor
```

登录态可用时可运行：

```bash
opencli xiaohongshu whoami -f json
```

## 稳定命令

所有自动化输出固定 JSON：

```bash
opencli xiaohongshu search "关键词" --limit 20 -f json
opencli xiaohongshu note "完整笔记URL" -f json
opencli xiaohongshu comments "完整笔记URL" --limit 20 --with-replies true -f json
opencli xiaohongshu download "完整笔记URL" --output "<noteFilesDir>" -f json
```

`search` 只负责发现候选。进入资料库并参与 AI 分析的笔记必须尽量读取详情。

## xsec_token 规则

`note`、`comments`、`download` 使用搜索结果里的完整 URL 或含 `xsec_token` 的链接。不要裸用 `note_id`。

## 防卡住硬规则

- 串行执行，不并发。
- `doctor` 只在任务开始前运行。
- 每条命令 20 到 30 秒超时。
- 每次 `opencli xiaohongshu ...` 动作前随机等待 3 到 9 秒。
- 单项最多重试 1 次；普通失败重试前随机等待 8 到 15 秒。
- 每篇笔记处理结束后随机等待 8 到 15 秒。
- 每个关键词处理结束后随机等待 10 到 18 秒。
- 整轮任务有全局请求上限；到上限就停止，避免后台持续刷新。
- 网页端「紧急停止」会写入停止信号；看到信号后立即收口，并执行 `opencli daemon stop`。
- 遇到 `too many requests`、验证码、访问过于频繁、风控等提示，立即标记账号被限流并执行 `opencli daemon stop`，不要重试。
- 搜索候选数、入选数量、评论条数、二级回复、素材下载、请求上限和命令超时属于用户需求参数，不因节奏控制自动改小。
- 每个关键词结束后立刻写状态。
- 连续 2 次浏览器连接类错误就停止整批任务。
- `agent-reach check-update` 不进入主流程。
- 命令返回后立即收口，不后台静默拖延。

## 常见处理

| 场景 | 处理 |
| --- | --- |
| OpenCLI 缺失 | 提示用户安装，用户确认后再安装 |
| 小红书未登录 | 提示用户在 Chrome 登录后回复继续 |
| 浏览器未连上 | 提示打开 Chrome 并启用 OpenCLI 扩展 |
| 单条命令超时 | 重试一次；仍失败则跳过该项 |
| 网页端紧急停止 | 立即停止任务，执行 `opencli daemon stop` |
| too many requests / 验证码 / 访问频繁 | 立即停止任务，提醒用户先不要继续抓 |
| 连续浏览器错误 | 停止整批任务，提示处理环境 |
| JSON 解析失败 | 保存 raw 输出，标记该项失败 |
