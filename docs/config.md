# 配置文件体系（StoryForge Lab）

本项目的 **服务端**（`server/index.mjs`）通过 dotenv 读取环境变量：
- `.env`（可选）
- `.env.local`（推荐：放真实密钥；不提交到 git）

仓库会提交：
- `.env.example`
- `.env.local.example`

它们是模板文件，不包含真实密钥。

## 本地开发

1. 在项目根目录复制模板：
   - 将 `.env.local.example` 复制为 `.env.local`
2. 打开 `.env.local`，填写必要项：
   - `DASHSCOPE_API_KEY`（或 `BAILIAN_API_KEY` 二选一）
3. 启动：
   - `npm run dev`（同时启动 server + web）
   - 或 `npm run dev:server`（只启动 server）

## 服务器部署

1. `git pull` 更新代码
2. 若没有 `.env.local`：
   - 将 `.env.local.example` 复制为 `.env.local`
3. 在 `.env.local` 填写真实密钥/Token（不要提交到 git）
4. 启动服务端进程（按你的部署方式运行 `node server/index.mjs`）

## 安全建议

不要提交这些文件到 git：
- `.env`
- `.env.local`
- `.env.*.local`

只提交模板文件：
- `.env.example`
- `.env.local.example`

