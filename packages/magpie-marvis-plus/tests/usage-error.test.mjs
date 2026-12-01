import test from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { recordFailure } from "../src/hooks/usage.mjs"

test("用量读取失败会写入脱敏诊断文件", () => {
  const dir = mkdtempSync(join(tmpdir(), "marvis-usage-error-"))
  try {
    const file = recordFailure(new Error("forced usage failure"), dir)
    assert.equal(file, join(dir, "marvis-wallet-error.json"))
    const data = JSON.parse(readFileSync(file, "utf8"))
    assert.equal(data.message, "forced usage failure")
    assert.match(data.at, /^\d{4}-\d{2}-\d{2}T/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
