#!/usr/bin/env node
// 一键发布 dsh-usage-radar：建 GitHub 仓库 → 推送 → 打 dsh-plugin topic。
// 需要环境变量 GITHUB_TOKEN（classic PAT，勾 repo 权限；或 fine-grained 勾
// Administration:write + Contents:write）。token 只在本进程内使用，不落盘。
//
//   GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs
//   GITHUB_TOKEN=ghp_xxx node scripts/publish.mjs --dry-run
//
// 成功后到 https://dsh.so/submit 粘贴仓库 URL 提交审核。

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const OWNER = 'Lendo527'
const API = 'https://api.github.com'
const dryRun = process.argv.includes('--dry-run')
const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const REPO = pkg.name

function fail(message) {
  console.error(`\n  ✗ ${message}\n`)
  process.exit(1)
}

function step(message) {
  console.log(`\n  ▸ ${message}`)
}

async function api(path, init = {}) {
  const response = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'user-agent': 'dsh-usage-radar-publish',
      'content-type': 'application/json',
      ...init.headers,
    },
  })
  const text = await response.text()
  let body = null
  try { body = text ? JSON.parse(text) : null } catch { body = { raw: text } }
  return { status: response.status, body }
}

if (dryRun) {
  console.log(`\n  dry-run: 将会创建 ${OWNER}/${REPO} 并推送当前分支`)
  console.log(`  token: ${token ? `已设置（前缀 ${token.slice(0, 4)}…，长度 ${token.length}）` : '未设置'}`)
  process.exit(0)
}
if (!token) fail('缺少 GITHUB_TOKEN。先创建 PAT：https://github.com/settings/tokens')

const who = await api('/user')
if (who.status !== 200) fail(`token 无效（HTTP ${who.status}）`)
step(`token 属于 ${who.body.login}`)

let repo = await api(`/repos/${OWNER}/${REPO}`)
if (repo.status === 404) {
  step(`创建仓库 ${OWNER}/${REPO}`)
  const created = await api('/user/repos', {
    method: 'POST',
    body: JSON.stringify({
      name: REPO,
      description: 'DSH 侧栏用量雷达：汇总本机全部会话的 Token 用量与 DeepSeek 账户余额。',
      homepage: `https://github.com/${OWNER}/${REPO}`,
      private: false,
      has_issues: true,
      has_wiki: false,
      has_projects: false,
    }),
  })
  if (created.status !== 201) fail(`建仓失败 HTTP ${created.status}: ${JSON.stringify(created.body).slice(0, 300)}`)
  repo = created
} else if (repo.status === 200) {
  step(`仓库已存在，复用 ${repo.body.full_name}`)
} else {
  fail(`查询仓库失败 HTTP ${repo.status}`)
}

const cloneUrl = repo.body.clone_url
try {
  execFileSync('git', ['remote', 'get-url', 'origin'], { stdio: 'pipe' })
  execFileSync('git', ['remote', 'set-url', 'origin', cloneUrl], { stdio: 'inherit' })
} catch {
  execFileSync('git', ['remote', 'add', 'origin', cloneUrl], { stdio: 'inherit' })
}
step(`origin → ${cloneUrl}`)

// 用 token 走 HTTPS 推送，推完立刻把 token 从 remote 里抹掉。
const authed = cloneUrl.replace('https://', `https://x-access-token:${token}@`)
try {
  step('推送 master')
  execFileSync('git', ['push', authed, 'HEAD:refs/heads/master'], { stdio: 'inherit' })
  execFileSync('git', ['push', authed, '--tags'], { stdio: 'inherit' })
} finally {
  execFileSync('git', ['remote', 'set-url', 'origin', cloneUrl], { stdio: 'inherit' })
}

step('设置默认分支为 master')
await api(`/repos/${OWNER}/${REPO}`, { method: 'PATCH', body: JSON.stringify({ default_branch: 'master' }) })

step('打 topic：dsh-plugin / dsh')
const topics = await api(`/repos/${OWNER}/${REPO}/topics`, {
  method: 'PUT',
  body: JSON.stringify({ names: ['dsh-plugin', 'dsh', 'usage', 'token', 'deepseek'] }),
})
if (topics.status !== 200) console.warn(`  ⚠ topic 设置失败 HTTP ${topics.status}（不影响提交）`)

console.log(`\n  ✓ https://github.com/${OWNER}/${REPO}`)
console.log(`\n  下一步：打开 https://dsh.so/submit ，粘贴 ${OWNER}/${REPO} 跑检查后提交。\n`)
