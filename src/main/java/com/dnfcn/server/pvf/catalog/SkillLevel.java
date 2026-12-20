package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

/** 技能编号 + 等级（+ 新角色默认快捷栏槽位）。 */
@ScriptExposed
public final class SkillLevel {

    /** 技能编号。 */
    public final int skillId;
    /** 技能等级。 */
    public final int level;
    /**
     * 默认快捷栏槽位（仅 defaultSkills 有意义，C# SqliteDb.GetCharacSkills：列表前 6 个且不是后跳 169 时为下标，否则 255 = 不入栏）；
     * 其它来源为 255。
     */
    public final int slot;

    public SkillLevel(int skillId, int level) {
        this(skillId, level, 255);
    }

    public SkillLevel(int skillId, int level, int slot) {
        this.skillId = skillId;
        this.level = level;
        this.slot = slot;
    }

    @Override
    public String toString() {
        return skillId + ":" + level + (slot != 255 ? "@" + slot : "");
    }
}
