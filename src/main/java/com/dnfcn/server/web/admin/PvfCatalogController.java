package com.dnfcn.server.web.admin;

import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.catalog.DungeonDef;
import com.dnfcn.server.pvf.catalog.ItemCatalog;
import com.dnfcn.server.pvf.catalog.ItemDef;
import com.dnfcn.server.pvf.catalog.JobCatalog;
import com.dnfcn.server.pvf.catalog.JobDef;
import com.dnfcn.server.pvf.catalog.QuestCatalog;
import com.dnfcn.server.pvf.catalog.QuestDef;
import com.dnfcn.server.pvf.catalog.SkillDef;
import com.dnfcn.server.pvf.npk.NpkIconService;
import com.dnfcn.server.web.RequireRole;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * PVF 静态目录检索（物品 / 任务 / 副本 / 职业）与 NPK 图标。目录说明见 docs/PVF_CATALOGS.md。
 * 浏览器 &lt;img&gt; 无法带 Authorization 头，前端在 URL 上加 token= 参数（拦截器已支持）。
 */
@RestController
@RequestMapping("/api/admin/pvf")
@RequireRole(1)
public class PvfCatalogController {

    private final PvfCatalogs catalogs;
    private final NpkIconService icons;

    public PvfCatalogController(PvfCatalogs catalogs, NpkIconService icons) {
        this.catalogs = catalogs;
        this.icons = icons;
    }

    private <T> T need(T catalog) {
        if (catalog == null) throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "PVF 目录尚未加载");
        return catalog;
    }

    private static Integer optInt(Integer v) {
        return v == null || v < 0 ? null : v;
    }

    // ------------------------------------------------------------------ 物品

    @GetMapping("/items")
    public Map<String, Object> items(@RequestParam(required = false) String q,
                                     @RequestParam(required = false) String category,
                                     @RequestParam(required = false) Integer minLevel,
                                     @RequestParam(required = false) Integer maxLevel,
                                     @RequestParam(required = false) Integer rarity,
                                     @RequestParam(defaultValue = "1") int page,
                                     @RequestParam(defaultValue = "30") int size) {
        ItemCatalog items = need(catalogs.items());
        int s = Math.max(1, Math.min(200, size));
        int p = Math.max(1, page);
        int total = items.count(q, category, optInt(minLevel), optInt(maxLevel), optInt(rarity));
        List<Map<String, Object>> list = new ArrayList<>();
        for (ItemDef d : items.search(q, category, optInt(minLevel), optInt(maxLevel), optInt(rarity), (p - 1) * s, s)) {
            list.add(brief(d));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("total", total);
        out.put("page", p);
        out.put("size", s);
        out.put("items", list);
        return out;
    }

    private Map<String, Object> brief(ItemDef d) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("id", d.id);
        m.put("name", d.name);
        m.put("category", d.category);
        m.put("equipType", d.equipType);
        m.put("minLevel", d.minLevel);
        m.put("rarity", d.rarity);
        m.put("wearSlot", d.wearSlot);
        m.put("durability", d.durability);
        m.put("stackLimit", d.stackLimit);
        m.put("iconImg", d.iconImg);
        m.put("iconFrame", d.iconFrame);
        m.put("iconUrl", iconUrl(d.iconImg, d.iconFrame));
        return m;
    }

    private static String iconUrl(String img, int frame) {
        if (img == null || img.isEmpty() || frame < 0) return null;
        return "/api/admin/pvf/icon?img=" + URLEncoder.encode(img, StandardCharsets.UTF_8) + "&frame=" + frame;
    }

    @GetMapping("/items/{id}")
    public Map<String, Object> item(@PathVariable long id) {
        ItemCatalog items = need(catalogs.items());
        ItemDef d = items.get(id);
        if (d == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "物品不存在: " + id);
        Map<String, Object> m = brief(d);
        m.put("categoryName", items.categoryName(d.category));
        m.put("explain", d.explain);
        m.put("path", d.path);
        m.put("kind", d.kind);
        m.put("equipTypeCode", d.equipTypeCode);
        m.put("stackableType", d.stackableType);
        m.put("invTab", d.invTab);
        m.put("slotStart", d.slotStart);
        m.put("slotEnd", d.slotEnd);
        m.put("space", d.space);
        m.put("spaceSlotStart", d.spaceSlotStart);
        m.put("spaceSlotEnd", d.spaceSlotEnd);
        m.put("isQuestItem", d.isQuestItem);
        m.put("grade", d.grade);
        m.put("price", d.price);
        m.put("value", d.value);
        m.put("sellPrice", d.sellPrice());
        m.put("creationRate", d.creationRate);
        m.put("usableJobs", d.usableJobs);
        m.put("attachType", d.attachType);
        m.put("itemGroup", d.itemGroup);
        m.put("weight", d.weight);
        m.put("subType", d.subType);
        m.put("canDestroy", d.canDestroy());
        m.put("canDisjoint", d.canDisjoint());
        m.put("otherCurrency", d.otherCurrency);
        return m;
    }

    @GetMapping("/item-categories")
    public List<Map<String, Object>> categories() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (ItemCatalog.CategoryInfo c : need(catalogs.items()).categoryInfos()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("key", c.key);
            m.put("name", c.name);
            m.put("count", c.count);
            out.add(m);
        }
        return out;
    }

    // ------------------------------------------------------------------ 图标

    @GetMapping("/icon")
    public ResponseEntity<byte[]> icon(@RequestParam String img, @RequestParam(defaultValue = "0") int frame) {
        byte[] png = icons.png(img, frame);
        if (png == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_PNG)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePrivate().immutable())
                .body(png);
    }

    // ------------------------------------------------------------------ 任务 / 副本 / 职业

    @GetMapping("/quests")
    public Map<String, Object> quests(@RequestParam(required = false) String q,
                                      @RequestParam(defaultValue = "1") int page,
                                      @RequestParam(defaultValue = "30") int size) {
        QuestCatalog quests = need(catalogs.quests());
        int s = Math.max(1, Math.min(200, size));
        int p = Math.max(1, page);
        List<Map<String, Object>> list = new ArrayList<>();
        for (QuestDef d : quests.search(q, (p - 1) * s, s)) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", d.id);
            m.put("name", d.name);
            m.put("grade", d.grade);
            m.put("type", d.questType);
            m.put("minLevel", d.minLevel);
            m.put("maxLevel", d.maxLevel);
            m.put("job", d.job);
            m.put("growType", d.growType);
            m.put("npc", d.npcIndex);
            m.put("completeNpc", d.completeNpcIndex);
            m.put("unused", d.isUnused);
            m.put("event", d.isEvent);
            m.put("preRequired", d.preRequiredQuestGroups);
            m.put("rewardType", d.rewardType);
            m.put("rewards", d.rewardItems.stream().map(r -> Map.of("itemId", r.itemId, "count", r.count)).toList());
            m.put("expReward", quests.expReward(d, d.minLevel));
            list.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("total", quests.count(q));
        out.put("page", p);
        out.put("size", s);
        out.put("items", list);
        return out;
    }

    @GetMapping("/dungeons")
    public List<Map<String, Object>> dungeons() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (DungeonDef d : need(catalogs.dungeons()).all()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("id", d.id);
            m.put("name", d.name);
            m.put("path", d.path);
            m.put("minLevel", d.minLevel);
            m.put("basisLevel", d.basisLevel);
            m.put("width", d.gridWidth);
            m.put("height", d.gridHeight);
            m.put("hasBossRoom", d.hasBossRoom);
            m.put("requiredItem", d.requiredItem);
            m.put("type", d.dungeonType);
            m.put("ancient", d.isAncient);
            m.put("hell", d.isHell);
            m.put("event", d.isEvent);
            out.add(m);
        }
        return out;
    }

    @GetMapping("/jobs")
    public List<Map<String, Object>> jobs() {
        JobCatalog jobs = need(catalogs.jobs());
        List<Map<String, Object>> out = new ArrayList<>();
        for (JobDef j : jobs.all()) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("job", j.job);
            m.put("tag", j.tag);
            m.put("name", j.name);
            m.put("growTypeNames", j.growTypeNames);
            m.put("defaultSkills", jobs.defaultSkills(j.job, 0).stream().map(s -> s.skillId).toList());
            List<Map<String, Object>> skills = new ArrayList<>();
            for (SkillDef s : jobs.skills(j.job)) {
                Map<String, Object> k = new LinkedHashMap<>();
                k.put("id", s.id);
                k.put("name", s.name);
                k.put("type", s.type);
                k.put("skillClass", s.skillClass);
                k.put("requiredLevel", s.requiredLevel);
                k.put("levelStep", s.levelStep);
                k.put("maxLevel", s.maxLevel);
                k.put("growTypeMaxLevels", s.growTypeMaxLevels);
                k.put("purchaseCost", s.purchaseCost);
                k.put("preRequired", s.preRequired.stream().map(p -> Map.of("skillId", p.skillId, "level", p.level)).toList());
                k.put("iconUrl", iconUrl(s.iconImg, s.iconFrame));
                skills.add(k);
            }
            m.put("skills", skills);
            out.add(m);
        }
        return out;
    }
}
