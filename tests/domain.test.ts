import { createServer } from 'vite'
import { strict as assert } from 'node:assert'

const server = await createServer({ server: { middlewareMode: true }, logLevel: 'error' })
try {
  const mod = await server.ssrLoadModule('/tests/domain-cases.ts')
  await mod.test(assert)
  console.log('全部断言通过')
} finally {
  await server.close()
}
