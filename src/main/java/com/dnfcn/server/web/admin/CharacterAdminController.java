package com.dnfcn.server.web.admin;

import com.dnfcn.server.data.CharacterData;
import com.dnfcn.server.data.GameRepository;
import com.dnfcn.server.data.TrackedRow;
import com.dnfcn.server.game.GameSession;
import com.dnfcn.server.game.SessionManager;
import com.dnfcn.server.pvf.PvfCatalogs;
import com.dnfcn.server.pvf.catalog.JobCatalog;
import com.dnfcn.server.script.ScriptRuntime;
import com.dnfcn.server.web.ApiSupport;
import com.dnfcn.server.web.RequireRole;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;

/**
 * 角色管理。
 * <p>
 * 在线角色的任何修改都在其会话线程中执行（修改内存存档 → 落库 → 调用 gm 公共库推送客户端），
 * 离线角色直接改库。发物品、完成任务等需要游戏规则的操作统一交给 JS 公共库 {@code gm}，可随时热更新。
 */
@RestController
@RequestMapping("/api/admin/characters")
@RequireRole(1)
public class CharacterAdminController {

    /** 允许在控制台（及 MCP update_character）直接编辑的 characters 字段。 */
    public static final Set<String> EDITABLE = Set.of("name", "job", "growType", "awakening", "level", "exp", "gold", "sp", "tp",
            "village", "area", "posX", "posY", "fatigueUsed", "fatigueMax", "fatigueBuff", "stamina", "winPoint", "pvpGrade", "pvpPoint",
            "bonusStr", "bonusVit", "bonusInt", "bonusSpr", "tutorialDone", "expertJob", "expertLevel", "expertExp", "skillTree", "displayOrder", "slot");

    private final JdbcTemplate jdbc;
    private final GameRepository repo;
    private final SessionManager sessions;
    private final ScriptRuntime runtime;
    private final PvfCatalogs catalogs;
    private final ApiSupport api;

    public CharacterAdminController(JdbcTemplate jdbc, GameRepository repo, SessionManager sessions, ScriptRuntime runtime,
                                    PvfCatalogs catalogs, ApiSupport api) {
        this.jdbc = jdbc;
        this.repo = repo;
        this.sessions = sessions;
        this.runtime = runtime;
        this.catalogs = catalogs;
        this.api = api;
    }

    @GetMapping
    public Map<String, Object> list(@RequestParam(required = false) String q, @RequestParam(required = false) Long accountId,
                                    @RequestParam(required = false) Integer job, @RequestParam(defaultValue = "false") boolean online,
                                    @RequestParam(defaultValue = "false") boolean deleted,
                                    @RequestParam(defaultValue = "1") int page, @RequestParam(defaultValue = "20") int size) {
        StringBuilder where = new StringBuilder(" WHERE c.deleted = ?");
        List<Object> args = new ArrayList<>();
        args.add(deleted ? 1 : 0);
        if (q != null && !q.isBlank()) {
            where.append(" AND (c.name LIKE ? OR c.id = ? OR a.username LIKE ?)");
            args.add("%" + q.trim() + "%");
            args.add(q.trim().matches("\\d+") ? Long.parseLong(q.trim()) : -1);
            args.add("%" + q.trim() + "%");
        }
        if (accountId != null) { where.append(" AND c.account_id = ?"); args.add(accountId); }
        if (job != null) { where.append(" AND c.job = ?"); args.add(job); }
        if (online) {
            List<Long> ids = sessions.playing().stream().map(s -> s.character().id()).toList();
            if (ids.isEmpty()) return Map.of("total", 0, "items", List.of());
            where.append(" AND c.id IN (").append(String.join(",", ids.stream().map(String::valueOf).toList())).append(")");
        }
        int sz = Math.min(200, Math.max(1, size));
        String from = " FROM characters c JOIN accounts a ON a.id = c.account_id";
        Long total = jdbc.queryForObject("SELECT COUNT(*)" + from + where, Long.class, args.toArray());
        List<Object> pageArgs = new ArrayList<>(args);
        pageArgs.add(sz);
        pageArgs.add((Math.max(1, page) - 1) * sz);
        List<Map<String, Object>> items = jdbc.queryForList(
                "SELECT c.id, c.account_id, a.username, c.name, c.job, c.grow_type, c.level, c.exp, c.gold, c.sp, c.village, c.area, "
                        + "c.fatigue_used, c.fatigue_max, c.created_at, c.last_login_at, c.play_seconds" + from + where
                        + " ORDER BY c.id DESC LIMIT ? OFFSET ?", pageArgs.toArray());
        for (Map<String, Object> m : items) m.put("online", sessions.byCharacter(((Number) m.get("id")).longValue()) != null);
        return Map.of("total", total == null ? 0 : total, "items", items);
    }

    /** 完整存档（在线时读取内存中的最新数据）。 */
    @GetMapping("/{id}")
    public Map<String, Object> get(@PathVariable long id) throws Exception {
        GameSession s = sessions.byCharacter(id);
        CharacterData ch = s != null ? s.lane().submit(s::character).get(5, TimeUnit.SECONDS) : repo.loadCharacter(id);
        if (ch == null) throw new IllegalArgumentException("角色不存在");
        Map<String, Object> m = new LinkedHashMap<>();
        if (s != null) {
            // 在会话线程中做快照，避免并发读写
            Map<String, Object> snap = s.lane().submit(() -> snapshot(ch)).get(5, TimeUnit.SECONDS);
            m.putAll(snap);
        } else {
            m.putAll(snapshot(ch));
        }
        m.put("online", s != null);
        m.put("sessionId", s == null ? null : s.id());
        m.put("account", jdbc.queryForMap("SELECT id, username, role, cera, cera_point FROM accounts WHERE id = ?", ch.accountId()));
        m.put("mails", jdbc.queryForList("SELECT * FROM mails WHERE character_id = ? ORDER BY id DESC LIMIT 50", id));
        return m;
    }

    private static Map<String, Object> snapshot(CharacterData ch) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("character", ch.row().toCamelMap());
        m.put("items", ch.items().list().stream().map(TrackedRow::toCamelMap).toList());
        m.put("skills", ch.skills().list().stream().map(TrackedRow::toCamelMap).toList());
        m.put("quests", ch.quests().list().stream().map(TrackedRow::toCamelMap).toList());
        m.put("dungeons", ch.dungeons().list().stream().map(TrackedRow::toCamelMap).toList());
        Map<String, Object> flags = new LinkedHashMap<>();
        for (String k : ch.flags().kinds()) flags.put(k, ch.flags().list(k));
        m.put("flags", flags);
        m.put("kv", ch.kv().snapshot());
        return m;
    }

    /** 修改角色字段。在线时先改内存再调用 gm.syncCharacter 推送客户端。 */
    @PutMapping("/{id}")
    public Map<String, Object> update(@PathVariable long id, @RequestBody Map<String, Object> body, HttpServletRequest req) throws Exception {
        Map<String, Object> fields = new LinkedHashMap<>();
        for (Map.Entry<String, Object> e : body.entrySet()) {
            if (!EDITABLE.contains(e.getKey())) throw new IllegalArgumentException("字段不可编辑: " + e.getKey());
            fields.put(e.getKey(), e.getValue());
        }
        if (fields.containsKey("name")) {
            String n = String.valueOf(fields.get("name")).trim();
            if (n.isEmpty() || n.length() > 12) throw new IllegalArgumentException("角色名需为 1~12 个字符");
            Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM characters WHERE name = ? AND id <> ?", Integer.class, n, id);
            if (dup != null && dup > 0) throw new IllegalArgumentException("角色名已存在");
        }
        GameSession s = sessions.byCharacter(id);
        if (s != null) {
            List<String> changed = s.lane().submit(() -> {
                Map<String, Object> eff = syncLevelAndExp(fields);
                for (Map.Entry<String, Object> e : eff.entrySet()) s.character().row().set(e.getKey(), e.getValue());
                runtime.flush(s);
                return new ArrayList<>(eff.keySet());
            }).get(5, TimeUnit.SECONDS);
            tryLib(s, "syncCharacter", changed);
            fields.clear();
            for (String k : changed) fields.put(k, s.character().row().get(k));
        } else {
            CharacterData ch = repo.loadCharacter(id);
            if (ch == null) throw new IllegalArgumentException("角色不存在");
            Map<String, Object> eff = syncLevelAndExp(fields);
            for (Map.Entry<String, Object> e : eff.entrySet()) ch.row().set(e.getKey(), e.getValue());
            repo.flush(ch);
            fields.clear();
            for (String k : eff.keySet()) fields.put(k, ch.row().get(k));
        }
        api.audit(req, "修改角色", String.valueOf(id), fields.toString());
        return Map.of("ok", true, "online", s != null, "applied", fields);
    }

    /**
     * 保持等级与经验严格一致（避免修改等级后经验低于当前等级阈值导致客户端经验条为负数）：
     * - 只改 level：将 level 限制在 [1, maxLevel]，并把 exp 同步为该等级起始经验 expForLevel(level)；
     * - 只改 exp：将 exp 限制在 [0, expForLevel(maxLevel)]，并把 level 同步为 levelForExp(exp)；
     * - 同时改 level 与 exp：将 level 限制在 [1, maxLevel]，并把 exp 限制在 [expForLevel(level), expForLevel(level+1)-1]。
     */
    private Map<String, Object> syncLevelAndExp(Map<String, Object> input) {
        Map<String, Object> out = new LinkedHashMap<>(input);
        boolean hasLv = out.containsKey("level") && out.get("level") != null;
        boolean hasExp = out.containsKey("exp") && out.get("exp") != null;
        if (!hasLv && !hasExp) return out;
        JobCatalog jobs = catalogs.jobs();
        if (jobs == null) return out;
        int maxLv = jobs.maxLevel();
        if (hasLv && !hasExp) {
            int lv = Math.max(1, Math.min(maxLv, toInt(out.get("level"))));
            out.put("level", lv);
            out.put("exp", jobs.expForLevel(lv));
        } else if (!hasLv) {
            long maxExp = jobs.expForLevel(maxLv);
            long exp = Math.max(0L, Math.min(maxExp, toLong(out.get("exp"))));
            out.put("exp", exp);
            out.put("level", jobs.levelForExp(exp));
        } else {
            int lv = Math.max(1, Math.min(maxLv, toInt(out.get("level"))));
            long minExp = jobs.expForLevel(lv);
            long maxExp = lv >= maxLv ? minExp : Math.max(minExp, jobs.expForLevel(lv + 1) - 1);
            long exp = Math.max(minExp, Math.min(maxExp, toLong(out.get("exp"))));
            out.put("level", lv);
            out.put("exp", exp);
        }
        return out;
    }

    private static long toLong(Object v) {
        if (v instanceof Number n) return n.longValue();
        return Long.parseLong(String.valueOf(v).trim());
    }

    private static int toInt(Object v) {
        return (int) toLong(v);
    }

    /**
     * 发放物品：调用 gm.giveItem(s|null, characterId, {itemId, count, upgrade, grade})。
     * 在线角色直接入包并推送；离线角色由脚本决定（默认写入邮件，上线后领取）。
     */
    @PostMapping("/{id}/items")
    public Map<String, Object> giveItem(@PathVariable long id, @RequestBody Map<String, Object> body, HttpServletRequest req) throws Exception {
        Object r = lib(id, "giveItem", body);
        api.audit(req, "发放物品", String.valueOf(id), body.toString());
        return Map.of("ok", true, "result", r == null ? "" : r);
    }

    /** 删除物品：gm.removeItem(s|null, characterId, space, slot)。 */
    @DeleteMapping("/{id}/items/{space}/{slot}")
    public Map<String, Object> removeItem(@PathVariable long id, @PathVariable int space, @PathVariable int slot, HttpServletRequest req) throws Exception {
        Object r = lib(id, "removeItem", Map.of("space", space, "slot", slot));
        api.audit(req, "删除物品", String.valueOf(id), "space=" + space + " slot=" + slot);
        return Map.of("ok", true, "result", r == null ? "" : r);
    }

    /** 完成任务：gm.completeQuest(s|null, characterId, {questId})，questId 为空时完成全部进行中的任务。 */
    @PostMapping("/{id}/quests/complete")
    public Map<String, Object> completeQuest(@PathVariable long id, @RequestBody Map<String, Object> body, HttpServletRequest req) throws Exception {
        Object r = lib(id, "completeQuest", body);
        api.audit(req, "完成任务", String.valueOf(id), body.toString());
        return Map.of("ok", true, "result", r == null ? "" : r);
    }

    /** 通用 GM 动作：gm.<action>(s|null, characterId, body)，便于在脚本里扩展新的 GM 功能。 */
    @PostMapping("/{id}/action/{action}")
    public Map<String, Object> action(@PathVariable long id, @PathVariable String action, @RequestBody(required = false) Map<String, Object> body,
                                      HttpServletRequest req) throws Exception {
        if (!action.matches("[A-Za-z][A-Za-z0-9_]{0,40}")) throw new IllegalArgumentException("非法动作名");
        Map<String, Object> b = body == null ? Map.of() : body;
        Object r = lib(id, action, b);
        api.audit(req, "GM 动作 " + action, String.valueOf(id), b.toString());
        return Map.of("ok", true, "result", r == null ? "" : r);
    }

    public record MailReq(String title, String body, Long gold, Integer itemId, Integer count, Integer upgrade) {}

    @PostMapping("/{id}/mail")
    public Map<String, Object> mail(@PathVariable long id, @RequestBody MailReq m, HttpServletRequest req) {
        jdbc.update("INSERT INTO mails (character_id, sender_name, title, body, gold, item_id, item_count, item_upgrade) VALUES (?,?,?,?,?,?,?,?)",
                id, "GM", m.title() == null ? "" : m.title(), m.body() == null ? "" : m.body(), m.gold() == null ? 0 : m.gold(),
                m.itemId() == null ? 0 : m.itemId(), m.count() == null ? 0 : m.count(), m.upgrade() == null ? 0 : m.upgrade());
        GameSession s = sessions.byCharacter(id);
        if (s != null) tryLib(s, "onMail", null);
        api.audit(req, "发送邮件", String.valueOf(id), String.valueOf(m));
        return Map.of("ok", true);
    }

    @PostMapping("/{id}/kick")
    public Map<String, Object> kick(@PathVariable long id, HttpServletRequest req) {
        GameSession s = sessions.byCharacter(id);
        if (s != null) s.close("GM 踢下线");
        api.audit(req, "踢下线角色", String.valueOf(id), null);
        return Map.of("ok", true);
    }

    @RequireRole(2)
    @DeleteMapping("/{id}")
    public Map<String, Object> delete(@PathVariable long id, HttpServletRequest req) {
        GameSession s = sessions.byCharacter(id);
        if (s != null) s.close("角色已删除");
        repo.softDeleteCharacter(id);
        api.audit(req, "删除角色", String.valueOf(id), null);
        return Map.of("ok", true);
    }

    @RequireRole(2)
    @PostMapping("/{id}/restore")
    public Map<String, Object> restore(@PathVariable long id, HttpServletRequest req) {
        Map<String, Object> c = jdbc.queryForMap("SELECT name FROM characters WHERE id = ?", id);
        String name = String.valueOf(c.get("name"));
        int hash = name.lastIndexOf('#');
        String restored = hash > 0 ? name.substring(0, hash) : name;
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM characters WHERE name = ? AND id <> ?", Integer.class, restored, id);
        if (dup != null && dup > 0) restored = name;
        jdbc.update("UPDATE characters SET deleted = 0, deleted_at = NULL, name = ? WHERE id = ?", restored, id);
        api.audit(req, "恢复角色", String.valueOf(id), restored);
        return Map.of("ok", true, "name", restored);
    }

    private Object lib(long characterId, String fn, Object arg) throws Exception {
        GameSession s = sessions.byCharacter(characterId);
        return runtime.callLibrary(s, "gm", fn, characterId, arg).get(10, TimeUnit.SECONDS);
    }

    private void tryLib(GameSession s, String fn, Object arg) {
        try {
            if (arg == null) runtime.callLibrary(s, "gm", fn).get(5, TimeUnit.SECONDS);
            else runtime.callLibrary(s, "gm", fn, arg).get(5, TimeUnit.SECONDS);
        } catch (Exception ignored) {
            // gm 库未实现该函数时忽略：数据已落库，客户端重新登录后生效
        }
    }
}
