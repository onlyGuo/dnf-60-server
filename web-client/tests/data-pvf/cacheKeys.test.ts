// OPFS/IDB 版本隔离纯函数：ch12 沿用旧根；非 A12 用 v2 隔离根；manifest 分槽与跨版本回退校验。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  A12_PROFILE_ID,
  LEGACY_A12_OPFS_ROOT,
  LEGACY_A12_IDB_NAME,
  MANIFEST_LATEST_KEY,
  safeProfileToken,
  opfsRootForProfile,
  idbNameForProfile,
  manifestSlotKey,
  manifestPointerKey,
  manifestMatchesProfile,
  manifestPvfFingerprint,
  manifestExeFingerprint,
  findManifestPvf,
  A12_BASELINE_PROFILE,
  A5_DRAFT_PROFILE,
} from '../../src/data-pvf/index.ts'

test('ch12 沿用旧根 dnf-a12-pvf-opfs-v1 / 旧 IDB；非 ch12 用 v2 隔离根（safeProfileToken 清洗）', () => {
  assert.equal(A12_PROFILE_ID, 'ch12')
  assert.equal(opfsRootForProfile('ch12'), LEGACY_A12_OPFS_ROOT)
  assert.equal(opfsRootForProfile('ch12'), 'dnf-a12-pvf-opfs-v1')
  assert.equal(idbNameForProfile('ch12'), LEGACY_A12_IDB_NAME)
  assert.equal(idbNameForProfile('ch12'), 'dnf-a12-pvf-idb-v1')
  assert.equal(opfsRootForProfile('ch5'), 'dnf-pvf-opfs-v2-ch5')
  assert.equal(idbNameForProfile('ch5'), 'dnf-pvf-idb-v2-ch5')
  assert.equal(opfsRootForProfile('A5/evil'), 'dnf-pvf-opfs-v2-a5_evil')
  assert.equal(safeProfileToken(''), 'unknown')
  assert.equal(safeProfileToken(null), 'unknown')
  assert.equal(safeProfileToken('  Ch5  '), 'ch5')
})

test('manifest 槽键与 profile 指针槽键（版本化命名，不与其他版本共享）', () => {
  assert.equal(MANIFEST_LATEST_KEY, 'manifest_latest.json')
  assert.equal(manifestSlotKey('c09ef03c5178c861'), 'manifest_c09ef03c5178c861.json')
  assert.equal(manifestSlotKey('bad/../version'), 'manifest_bad_.._version.json')
  assert.equal(manifestPointerKey('ch12'), 'manifest_slot_ch12.json')
  assert.equal(manifestPointerKey('ch5'), 'manifest_slot_ch5.json')
})

const A12_MANIFEST = {
  version: 'c09ef03c5178c861',
  files: [
    { path: 'Script.pvf', size: A12_BASELINE_PROFILE.detect.pvf!.size, sha256: A12_BASELINE_PROFILE.detect.pvf!.sha256 },
    { path: 'DNF.exe', size: A12_BASELINE_PROFILE.detect.exe!.size, sha256: A12_BASELINE_PROFILE.detect.exe!.sha256 },
  ],
}

test('manifestMatchesProfile：A12 manifest 只对 ch12 通过；对 ch5 拒绝（绝不跨版本回退旧 A12 manifest）', () => {
  assert.equal(manifestMatchesProfile(A12_MANIFEST, A12_BASELINE_PROFILE), true)
  assert.equal(manifestMatchesProfile(A12_MANIFEST, A5_DRAFT_PROFILE), false)
  assert.equal(manifestMatchesProfile(A12_MANIFEST, null), false)
  // Script.pvf sha 改一个字符 → ch12 不通过
  const tampered = JSON.parse(JSON.stringify(A12_MANIFEST))
  tampered.files[0].sha256 = 'f'.repeat(64)
  assert.equal(manifestMatchesProfile(tampered, A12_BASELINE_PROFILE), false)
  // 新格式 manifest 的 profileId 字段不一致也拒绝
  const wrongProfileId = { ...A12_MANIFEST, profileId: 'ch5' }
  assert.equal(manifestMatchesProfile(wrongProfileId, A12_BASELINE_PROFILE), false)
})

test('manifest 指纹读取：Script.pvf / exe 查找（大小写不敏感、子目录）', () => {
  const fp = manifestPvfFingerprint(A12_MANIFEST)
  assert.deepEqual(fp, { sha256: A12_BASELINE_PROFILE.detect.pvf!.sha256, size: A12_BASELINE_PROFILE.detect.pvf!.size })
  const exe = manifestExeFingerprint(A12_MANIFEST, 'DNF.exe')
  assert.equal(exe?.file, 'DNF.exe')
  assert.equal(exe?.sha256, A12_BASELINE_PROFILE.detect.exe!.sha256)
  assert.equal(findManifestPvf({ files: [{ path: 'bin\\SCRIPT.PVF', size: 1, sha256: 'a'.repeat(64) }] })?.path, 'bin\\SCRIPT.PVF')
  // A5 的 DNF_test.exe 在 A12 manifest 中不存在 → 无指纹
  assert.equal(manifestExeFingerprint(A12_MANIFEST, 'DNF_test.exe'), null)
})
