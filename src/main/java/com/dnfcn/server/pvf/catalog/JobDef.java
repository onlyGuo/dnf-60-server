package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.util.List;

/** 职业定义（character/character.lst → .chr）。 */
@ScriptExposed
public final class JobDef {

    /** 职业编号：0 鬼剑士、1 格斗家、2 神枪手、3 魔法师、4 圣职者、5 女神枪手（以 character.lst 为准）。 */
    public final int job;
    /** [job] 标签（去括号，如 "swordman"、"at gunner"）。 */
    public final String tag;
    /** 中文名（取 [growtype name] 第一项，即未转职名称）。 */
    public final String name;
    /** .chr 路径（小写）。 */
    public final String path;
    /** [growtype name] 各成长类型名称（下标 = growType 0..4）。 */
    public final List<String> growTypeNames;
    /** 技能列表 .lst 路径。 */
    public final String skillListPath;

    JobDef(int job, String tag, String name, String path, List<String> growTypeNames, String skillListPath) {
        this.job = job;
        this.tag = tag;
        this.name = name;
        this.path = path;
        this.growTypeNames = List.copyOf(growTypeNames);
        this.skillListPath = skillListPath;
    }

    /** 成长类型数量。 */
    public int growTypeCount() {
        return growTypeNames.size();
    }

    /** 成长类型名称，越界返回空串。 */
    public String growTypeName(int growType) {
        return growType >= 0 && growType < growTypeNames.size() ? growTypeNames.get(growType) : "";
    }
}
