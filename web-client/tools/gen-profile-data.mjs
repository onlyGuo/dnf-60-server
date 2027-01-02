// 生成 src/data/profileData.ts：把 src/data/profiles/*.json 机械转为 TS 常量
// （tsconfig 未启用 resolveJsonModule，不能直接导入 JSON）。
// 用法：cd web-client; node tools/gen-profile-data.mjs
// 一致性由 tests/physics/physics.test.ts「profile 数据同源」测试校验（TS 常量 === JSON 文件内容）。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const dir = path.join(__dirname, '..', 'src', 'data')
const profilesDir = path.join(dir, 'profiles')

const read = (name) => JSON.parse(fs.readFileSync(path.join(profilesDir, name), 'utf8'))
const ch12 = read('ch12.profile.json')
const lineA = read('ch12.lineA.json')
const ch5 = read('ch5.profile.json')

const header = [
  '// 由 src/data/profiles/*.json 机械生成的 TS 常量（tsconfig 未启用 resolveJsonModule，不能直接导入 JSON）。',
  '// 数据源：docs/design/examples/*.profile.json（dnf/version-profile/1）与线 A 补充校准 ch12.lineA.json',
  '// 一致性由 tests/physics/physics.test.ts「profile 数据同源」校验（TS 常量 === JSON 文件内容）。',
  '// 重新生成：cd web-client; node tools/gen-profile-data.mjs',
  '',
].join('\n')

const body = [
  header,
  'export const CH12_PROFILE: unknown = ' + JSON.stringify(ch12, null, 2),
  '',
  'export const CH12_LINEA: unknown = ' + JSON.stringify(lineA, null, 2),
  '',
  'export const CH5_PROFILE: unknown = ' + JSON.stringify(ch5, null, 2),
  '',
].join('\n')

const out = path.join(dir, 'profileData.ts')
fs.writeFileSync(out, body, 'utf8')
console.log('generated', path.relative(process.cwd(), out), body.length, 'bytes')
