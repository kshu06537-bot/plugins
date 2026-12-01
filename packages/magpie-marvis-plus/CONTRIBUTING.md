# 贡献指南

这是 `magpie-marvis-plus`，一个独立维护的 magpie 供应商插件。
上游是 [MYCF711/magpie-marvis](https://github.com/MYCF711/magpie-marvis)，provider id
保持 `marvis`，与上游插件互斥。完整归属见 [UPSTREAM.md](./UPSTREAM.md)。
本项目按 AI-first 模式维护；维护者会让 AI 在验证通过后直接完成分支、PR、合并和发版。

## 开发

需要 Node `^22.19.0` 或 `>=24`。

```bash
node scripts/check.mjs
node --test
```

不发 npm。版本通过 GitHub tag / Release 分发。

## 结构

| 路径 | 内容 |
|---|---|
| `index.mjs` | 插件装配 |
| `src/hooks/` | config / auth / loader / refresh / usage / models |
| `src/marvis/` | 登录、协议、图片、设备指纹、工具 schema |
| `tests/` | 离线语义测试与 live 端到端测试 |

## 改动规则

- **provider id 不要改**：保持 `marvis`，否则现有登录态、模型名和路由会断
- **身份句只改 system 首行**：上游只拦首行；不要动 user / assistant / 第二行
- **能不改就不改**：身份句归一只插入一个字符；其余字节保持不变
- **403 兜底只重试一次**：只在 `403 + 非法请求` 时插入兼容前言，不循环请求
- **新增过滤指纹必须带测试**：至少覆盖原句、已修形态、非首行/user 位置
- **不要提交凭据、登录态、probe 原始文件**

## 分支与 PR

- `main` 受保护，必须通过 PR 合入
- 从最新 `main` 切 `feat/*`、`fix/*`、`docs/*`、`chore/*`
- `rules` CI、对话解决和线性历史全部通过后才可合并
- 只允许 squash merge；合并后自动删除功能分支
- 不直接向 `main` push，不使用 merge commit 或 rebase merge

```bash
git switch main
git pull --ff-only
git switch -c fix/xxx
git push -u origin fix/xxx
gh pr create --repo kshu06537-bot/magpie-marvis-plus --base main --head kshu06537-bot:fix/xxx
gh pr merge --repo kshu06537-bot/magpie-marvis-plus --squash --delete-branch
```

## 发版

```bash
git switch main
git pull --ff-only
git tag -a vX.Y.Z -m "vX.Y.Z"
git push origin vX.Y.Z
gh release create vX.Y.Z
```

Release 正文来自 `CHANGELOG.md`。不要发布 npm。

## 许可与归属

MIT。保留上游版权与 `NOTICE.md` 归属；新增文件不要删掉上游许可声明。


