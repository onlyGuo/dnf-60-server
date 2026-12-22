package com.dnfcn.server.pvf;

import com.dnfcn.server.config.DnfProperties;
import com.dnfcn.server.pvf.catalog.DungeonCatalog;
import com.dnfcn.server.pvf.catalog.EtcCatalog;
import com.dnfcn.server.pvf.catalog.ItemCatalog;
import com.dnfcn.server.pvf.catalog.JobCatalog;
import com.dnfcn.server.pvf.catalog.MonsterCatalog;
import com.dnfcn.server.pvf.catalog.NpcCatalog;
import com.dnfcn.server.pvf.catalog.QuestCatalog;
import com.dnfcn.server.pvf.catalog.RulesCatalog;
import com.dnfcn.server.pvf.catalog.TownCatalog;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 「PVF 序列化后的静态对象」目录集合：启动时由 Script.pvf 构建，脚本中以 {@code pvf.<名称>} 访问，
 * 例如 {@code pvf.items.get(27000)}、{@code pvf.quests.get(1016)}。
 * <p>
 * 每个目录类需标注 {@link com.dnfcn.server.script.ScriptExposed}，并在 {@link #init()} 中注册。
 * 目录对象构建很快（只记录依赖），重数据在首次访问时解析；init 之后会在后台线程预热物品与任务目录。
 * 目录说明见 docs/PVF_CATALOGS.md。
 */
@Service
public class PvfCatalogs {

    private static final Logger log = LoggerFactory.getLogger(PvfCatalogs.class);

    private final PvfService pvf;
    private final Path dataDir;
    private volatile String clientVersion = com.dnfcn.server.script.ScriptStore.DEFAULT_VERSION;
    private volatile Map<String, Object> catalogs = new LinkedHashMap<>();

    @org.springframework.beans.factory.annotation.Autowired
    public PvfCatalogs(PvfService pvf, DnfProperties props) {
        this(pvf, Path.of(props.getPaths().getData()));
    }

    /** 测试 / 工具用：直接指定服务端数据目录。 */
    public PvfCatalogs(PvfService pvf, Path dataDir) {
        this.pvf = pvf;
        this.dataDir = dataDir;
    }

    public PvfService pvf() { return pvf; }

    public void setClientVersion(String cv) {
        this.clientVersion = cv == null || cv.isBlank() ? com.dnfcn.server.script.ScriptStore.DEFAULT_VERSION : cv;
    }

    public String clientVersion() { return clientVersion; }

    /** 构建全部目录（PVF 打开后调用；重新加载 PVF 后再次调用即重建）。 */
    public synchronized void init() {
        long t = System.currentTimeMillis();
        Map<String, Object> m = new LinkedHashMap<>();
        ItemCatalog items = new ItemCatalog(pvf);
        JobCatalog jobs = new JobCatalog(pvf);
        QuestCatalog quests = new QuestCatalog(pvf);
        MonsterCatalog monsters = new MonsterCatalog(pvf, items);
        DungeonCatalog dungeons = new DungeonCatalog(pvf, monsters, clientVersion);
        TownCatalog towns = new TownCatalog(pvf);
        RulesCatalog rules = new RulesCatalog(pvf, jobs, dataDir);
        NpcCatalog npcs = new NpcCatalog(pvf);
        EtcCatalog etc = new EtcCatalog(pvf, dungeons);
        m.put("items", items);
        m.put("jobs", jobs);
        m.put("quests", quests);
        m.put("dungeons", dungeons);
        m.put("monsters", monsters);
        m.put("towns", towns);
        m.put("rules", rules);
        m.put("npcs", npcs);
        m.put("etc", etc);
        catalogs = m;
        log.info("PVF 静态目录注册完成：{}，用时 {}ms（数据在首次访问时解析）", m.keySet(), System.currentTimeMillis() - t);
        Thread warm = new Thread(() -> {
            long w = System.currentTimeMillis();
            try {
                items.warmUp();
                quests.warmUp();
                jobs.all();
                towns.all();
                log.info("PVF 目录预热完成：物品 {}、任务 {}，用时 {}ms", items.size(), quests.size(), System.currentTimeMillis() - w);
            } catch (RuntimeException e) {
                log.warn("PVF 目录预热失败: {}", e.toString());
            }
        }, "pvf-catalog-warmup");
        warm.setDaemon(true);
        warm.start();
    }

    public void register(String name, Object catalog) {
        Map<String, Object> m = new LinkedHashMap<>(catalogs);
        m.put(name, catalog);
        catalogs = m;
    }

    public Object get(String name) { return catalogs.get(name); }

    @SuppressWarnings("unchecked")
    public <T> T get(String name, Class<T> type) {
        Object o = catalogs.get(name);
        return type.isInstance(o) ? (T) o : null;
    }

    public Map<String, Object> all() { return catalogs; }

    /** 物品目录（未 init 时为 null）。 */
    public ItemCatalog items() { return get("items", ItemCatalog.class); }

    /** 职业目录。 */
    public JobCatalog jobs() { return get("jobs", JobCatalog.class); }

    /** 任务目录。 */
    public QuestCatalog quests() { return get("quests", QuestCatalog.class); }

    /** 副本目录。 */
    public DungeonCatalog dungeons() { return get("dungeons", DungeonCatalog.class); }

    /** 怪物目录。 */
    public MonsterCatalog monsters() { return get("monsters", MonsterCatalog.class); }

    /** 城镇目录。 */
    public TownCatalog towns() { return get("towns", TownCatalog.class); }

    /** 规则目录。 */
    public RulesCatalog rules() { return get("rules", RulesCatalog.class); }

    /** NPC / 商店目录。 */
    public NpcCatalog npcs() { return get("npcs", NpcCatalog.class); }

    /** 杂项目录。 */
    public EtcCatalog etc() { return get("etc", EtcCatalog.class); }
}
