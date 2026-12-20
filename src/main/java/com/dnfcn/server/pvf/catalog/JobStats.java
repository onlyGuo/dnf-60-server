package com.dnfcn.server.pvf.catalog;

import com.dnfcn.server.script.ScriptExposed;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/**
 * 某职业 / 转职 / 等级的基础属性（C# ChannelServerHandler.BuildPvfStatBlob）。
 * <p>
 * 每项值 = .chr [initial value] 初值 + (等级 - 1) × [growtype N+1] 成长值；
 * 抗性、移速、攻速、施放速度、跳跃力、体重只取初值。字段为 PVF 原值（浮点），
 * 带 10 后缀的整数字段是属性块中写入的值（PVF 值 × 10，按 C# 的 float 运算与截断规则）。
 */
@ScriptExposed
public final class JobStats {

    /** 职业编号。 */
    public final int job;
    /** 转职（成长类型）0..4。 */
    public final int growType;
    /** 等级。 */
    public final int level;

    /** [HP MAX] 最大 HP。 */
    public final double hpMax;
    /** [MP MAX] 最大 MP。 */
    public final double mpMax;
    /** [physical attack] 力量。 */
    public final double strength;
    /** [physical defense] 体力。 */
    public final double vitality;
    /** [magical attack] 智力。 */
    public final double intelligence;
    /** [magical defense] 精神。 */
    public final double spirit;
    /** [fire resistance] 火属性抗性（仅初值）。 */
    public final double fireResistance;
    /** [water resistance] 冰属性抗性（仅初值）。 */
    public final double waterResistance;
    /** [dark resistance] 暗属性抗性（仅初值）。 */
    public final double darkResistance;
    /** [light resistance] 光属性抗性（仅初值）。 */
    public final double lightResistance;
    /** [inventory limit] 负重上限（克）。 */
    public final double inventoryLimit;
    /** [HP regen speed] HP 回复速度。 */
    public final double hpRegen;
    /** [MP regen speed] MP 回复速度。 */
    public final double mpRegen;
    /** [move speed] 移动速度（仅初值，典型 850）。 */
    public final double moveSpeed;
    /** [attack speed] 攻击速度（仅初值，典型 850）。 */
    public final double attackSpeed;
    /** [cast speed] 施放速度（仅初值，典型 700）。 */
    public final double castSpeed;
    /** [hit recovery] 硬直（受击恢复）。 */
    public final double hitRecovery;
    /** [jump power] 跳跃力（仅初值，典型 430）。 */
    public final double jumpPower;
    /** [weight] 角色体重（克，仅初值，典型 68000）。 */
    public final double weight;
    /** [jump speed]（仅初值，不进属性块）。 */
    public final double jumpSpeed;

    /** 属性块 [0..3] i32 HP MAX × 10。 */
    public final int hpMax10;
    /** 属性块 [4..7] i32 MP MAX × 10。 */
    public final int mpMax10;
    /** 属性块 [8..9] u16 力量 × 10。 */
    public final int strength10;
    /** 属性块 [10..11] u16 体力 × 10。 */
    public final int vitality10;
    /** 属性块 [12..13] u16 智力 × 10。 */
    public final int intelligence10;
    /** 属性块 [14..15] u16 精神 × 10。 */
    public final int spirit10;
    /** 属性块 [16..17] i16 火抗 × 10。 */
    public final int fireResistance10;
    /** 属性块 [18..19] i16 冰抗 × 10。 */
    public final int waterResistance10;
    /** 属性块 [20..21] i16 暗抗 × 10。 */
    public final int darkResistance10;
    /** 属性块 [22..23] i16 光抗 × 10。 */
    public final int lightResistance10;
    /** 属性块 [58..61] i32 负重 × 10。 */
    public final int inventoryLimit10;
    /** 属性块 [62..63] i16 HP 回复 × 10。 */
    public final int hpRegen10;
    /** 属性块 [64..65] i16 MP 回复 × 10。 */
    public final int mpRegen10;
    /** 属性块 [66..69] i32 移速 × 10。 */
    public final int moveSpeed10;
    /** 属性块 [70..71] u16 攻速 × 10。 */
    public final int attackSpeed10;
    /** 属性块 [72..73] u16 施放速度 × 10。 */
    public final int castSpeed10;
    /** 属性块 [74..75] i16 硬直 × 10。 */
    public final int hitRecovery10;
    /** 属性块 [76..77] i16 跳跃力 × 10。 */
    public final int jumpPower10;
    /** 属性块 [78..81] i32 体重 × 10。 */
    public final int weight10;

    JobStats(int job, int growType, int level, float[] init, float[] grow, float jumpSpeed) {
        this.job = job;
        this.growType = growType;
        this.level = level;
        int up = Math.max(0, level - 1);
        float hp = init[0] + up * grow[0], mp = init[1] + up * grow[1];
        float str = init[2] + up * grow[2], vit = init[3] + up * grow[3];
        float in = init[4] + up * grow[4], spr = init[5] + up * grow[5];
        float inv = init[10] + up * grow[10], hpr = init[11] + up * grow[11], mpr = init[12] + up * grow[12];
        float hit = init[16] + up * grow[16];
        this.hpMax = hp;
        this.mpMax = mp;
        this.strength = str;
        this.vitality = vit;
        this.intelligence = in;
        this.spirit = spr;
        this.fireResistance = init[6];
        this.waterResistance = init[7];
        this.darkResistance = init[8];
        this.lightResistance = init[9];
        this.inventoryLimit = inv;
        this.hpRegen = hpr;
        this.mpRegen = mpr;
        this.moveSpeed = init[13];
        this.attackSpeed = init[14];
        this.castSpeed = init[15];
        this.hitRecovery = hit;
        this.jumpPower = init[17];
        this.weight = init[18];
        this.jumpSpeed = jumpSpeed;
        this.hpMax10 = (int) (hp * 10f);
        this.mpMax10 = (int) (mp * 10f);
        this.strength10 = (int) Math.max(0f, str * 10f) & 0xFFFF;
        this.vitality10 = (int) Math.max(0f, vit * 10f) & 0xFFFF;
        this.intelligence10 = (int) Math.max(0f, in * 10f) & 0xFFFF;
        this.spirit10 = (int) Math.max(0f, spr * 10f) & 0xFFFF;
        this.fireResistance10 = (short) (int) (init[6] * 10f);
        this.waterResistance10 = (short) (int) (init[7] * 10f);
        this.darkResistance10 = (short) (int) (init[8] * 10f);
        this.lightResistance10 = (short) (int) (init[9] * 10f);
        this.inventoryLimit10 = (int) (inv * 10f);
        this.hpRegen10 = (short) (int) (hpr * 10f);
        this.mpRegen10 = (short) (int) (mpr * 10f);
        this.moveSpeed10 = (int) (init[13] * 10f);
        this.attackSpeed10 = (int) (init[14] * 10f) & 0xFFFF;
        this.castSpeed10 = (int) (init[15] * 10f) & 0xFFFF;
        this.hitRecovery10 = (short) (int) (hit * 10f);
        this.jumpPower10 = (short) (int) (init[17] * 10f);
        this.weight10 = (int) (init[18] * 10f);
    }

    /** 87 字节角色属性块（C# BuildPvfStatBlob 布局），不含 GM 附加四维。 */
    public byte[] statBlob(int stamina) {
        return statBlob(stamina, 0, 0, 0, 0);
    }

    /**
     * 87 字节角色属性块（小端）：bonus* 为附加的力量/体力/智力/精神（整数点，内部 × 10 后累加，截断到 0..65535）；
     * [24..57] 17 个状态抗性写 0，[82] u8 体力值 stamina（0..100），[83..86] f32 0。
     */
    public byte[] statBlob(int stamina, int bonusStr, int bonusVit, int bonusInt, int bonusSpr) {
        ByteBuffer b = ByteBuffer.allocate(87).order(ByteOrder.LITTLE_ENDIAN);
        b.putInt(0, hpMax10);
        b.putInt(4, mpMax10);
        b.putShort(8, (short) clamp16(strength10 + bonusStr * 10));
        b.putShort(10, (short) clamp16(vitality10 + bonusVit * 10));
        b.putShort(12, (short) clamp16(intelligence10 + bonusInt * 10));
        b.putShort(14, (short) clamp16(spirit10 + bonusSpr * 10));
        b.putShort(16, (short) fireResistance10);
        b.putShort(18, (short) waterResistance10);
        b.putShort(20, (short) darkResistance10);
        b.putShort(22, (short) lightResistance10);
        b.putInt(58, inventoryLimit10);
        b.putShort(62, (short) hpRegen10);
        b.putShort(64, (short) mpRegen10);
        b.putInt(66, moveSpeed10);
        b.putShort(70, (short) attackSpeed10);
        b.putShort(72, (short) castSpeed10);
        b.putShort(74, (short) hitRecovery10);
        b.putShort(76, (short) jumpPower10);
        b.putInt(78, weight10);
        b.put(82, (byte) Math.max(0, Math.min(255, stamina)));
        b.putFloat(83, 0f);
        return b.array();
    }

    private static int clamp16(int v) {
        return Math.max(0, Math.min(65535, v));
    }
}
