package com.dnfcn.server.version;

import java.nio.file.Path;

/**
 * 一个客户端版本（client_versions 表的一行，路径已解析为绝对路径）。
 *
 * @param code        版本代号（主键，例如 ch5 / ch12）
 * @param gameRootRaw 数据库中配置的游戏目录（可为空串 = 默认）
 * @param pvfPathRaw  数据库中配置的 Script.pvf 路径（可为空串 = 游戏目录/Script.pvf）
 * @param gameRoot    解析后的游戏客户端目录
 * @param pvfPath     解析后的 Script.pvf 路径
 * @param patchDir    补丁文件集目录（含 manifest.json；不存在时不同步补丁）
 * @param backupDir   PVF 备份目录
 */
public record ClientVersion(String code, String name, String gameRootRaw, String pvfPathRaw, boolean builtin, boolean active,
                            int sortOrder, String remark, String updatedBy, long updatedAt,
                            Path gameRoot, Path pvfPath, Path patchDir, Path backupDir) {
}
