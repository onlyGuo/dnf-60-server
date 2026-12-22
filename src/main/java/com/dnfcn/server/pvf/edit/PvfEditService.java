package com.dnfcn.server.pvf.edit;

import com.dnfcn.server.pvf.PvfArchive;
import com.dnfcn.server.pvf.PvfService;
import com.dnfcn.server.pvf.PvfWriter;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.CharsetEncoder;
import java.nio.charset.CodingErrorAction;
import java.security.MessageDigest;
import java.sql.Timestamp;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * PVF 编辑：保存为「待应用变更」（pvf_pending_edits 表），不改动 Script.pvf；由 {@link PvfApplyService} 一键应用。
 * <ul>
 *   <li>文本编码：普通脚本 CP949，路径含 ".chn." 的中文字符串文件 GBK（与 {@link PvfService#text} 一致），可显式指定。</li>
 *   <li>二进制文件（扩展名属于图片/音频/程序，或内容含 NUL 字节）不允许文本编辑，只能上传替换。</li>
 *   <li>同一路径多次保存会覆盖；保存后与原文件完全相同则自动撤销该变更。</li>
 * </ul>
 */
@Service
public class PvfEditService {

    public static final String OP_UPSERT = "upsert";
    public static final String OP_DELETE = "delete";
    /** 单个文件内容上限（受 MySQL max_allowed_packet 限制）。 */
    public static final int MAX_SIZE = 32 << 20;
    private static final Set<String> BINARY_EXT = Set.of("img", "npk", "ogg", "wav", "mp3", "png", "jpg", "jpeg", "bmp", "gif",
            "dds", "tga", "dll", "exe", "bin", "zip", "pvf");

    private final JdbcTemplate jdbc;
    private final PvfService pvf;
    /** 所属客户端版本（Spring 单例跟随激活版本切换；未激活版本使用独立实例）。 */
    private volatile String clientVersion;
    private volatile boolean frozen;

    /** 一条待应用变更（不含内容）。 */
    public record Pending(String path, String op, String charset, int size, String sha256, String origSha256, String note,
                          String updatedBy, long updatedAt, boolean existsInPvf, boolean conflict, String currentSha256) {}

    /** 应用时使用的完整变更。 */
    public record Change(String path, String op, byte[] content, String origSha256, long updatedAt) {}

    @org.springframework.beans.factory.annotation.Autowired
    public PvfEditService(JdbcTemplate jdbc, PvfService pvf) {
        this(jdbc, pvf, "ch5");
    }

    public PvfEditService(JdbcTemplate jdbc, PvfService pvf, String clientVersion) {
        this.jdbc = jdbc;
        this.pvf = pvf;
        this.clientVersion = clientVersion;
    }

    public String clientVersion() { return clientVersion; }

    public PvfService pvf() { return pvf; }

    /** 切换激活版本时调用（仅 Spring 单例）。 */
    public void setClientVersion(String cv) { this.clientVersion = cv; }

    public boolean frozen() { return frozen; }

    /** 应用/恢复期间冻结编辑。 */
    void freeze(boolean f) { frozen = f; }

    private void checkFrozen() {
        if (frozen) throw new IllegalStateException("正在应用 PVF 变更或从备份恢复，请稍候再保存");
    }

    // =====================================================================
    // 路径 / 编码
    // =====================================================================

    /** 规范化并校验 PVF 内路径。 */
    public static String normPath(String path) {
        if (path == null) throw new IllegalArgumentException("缺少路径");
        String p = PvfArchive.normalize(path.trim());
        if (p.isEmpty() || p.endsWith("/")) throw new IllegalArgumentException("路径必须是文件，例如 character/swordman/swordman.chr");
        if (p.length() > 512) throw new IllegalArgumentException("路径过长（最多 512 个字符）");
        for (String part : p.split("/")) {
            if (part.isEmpty() || part.equals(".") || part.equals("..")) throw new IllegalArgumentException("非法路径: " + path);
        }
        for (char c : p.toCharArray()) if (c < 0x20) throw new IllegalArgumentException("路径含控制字符: " + path);
        return p;
    }

    /** 按请求或文件类型选择文本编码：未指定时 *.chn.* 用 GBK，其余 CP949。 */
    public static Charset charsetFor(String path, String requested) {
        if (requested == null || requested.isBlank()) return PvfService.charsetFor(path);
        String r = requested.trim().toUpperCase(Locale.ROOT);
        return switch (r) {
            case "CP949", "MS949", "X-WINDOWS-949", "EUC-KR", "KOREAN" -> PvfArchive.CP949;
            case "GBK", "GB2312", "CP936", "GB18030" -> PvfArchive.GBK;
            default -> throw new IllegalArgumentException("不支持的编码 " + requested + "（只能是 CP949 或 GBK）");
        };
    }

    public static String charsetName(Charset cs) {
        return cs == PvfArchive.GBK || cs.name().equalsIgnoreCase("GBK") ? "GBK" : "CP949";
    }

    /** 是否视为二进制文件（扩展名，或前 64KB 中出现 NUL 字节）。 */
    public static boolean isBinary(String path, byte[] bytes) {
        String p = path.toLowerCase(Locale.ROOT);
        int dot = p.lastIndexOf('.');
        if (dot >= 0 && BINARY_EXT.contains(p.substring(dot + 1))) return true;
        if (bytes == null) return false;
        int n = Math.min(bytes.length, 64 << 10);
        for (int i = 0; i < n; i++) if (bytes[i] == 0) return true;
        return false;
    }

    /** 严格编码，遇到无法表示的字符时报出行号与字符。 */
    static byte[] encodeStrict(String text, Charset cs) {
        CharsetEncoder enc = cs.newEncoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT);
        try {
            ByteBuffer bb = enc.encode(CharBuffer.wrap(text));
            byte[] b = new byte[bb.remaining()];
            bb.get(b);
            return b;
        } catch (CharacterCodingException e) {
            // 定位第一个无法编码的字符
            CharsetEncoder probe = cs.newEncoder();
            int line = 1;
            for (int i = 0; i < text.length(); i++) {
                char ch = text.charAt(i);
                if (ch == '\n') line++;
                int cp = text.codePointAt(i);
                String s = new String(Character.toChars(cp));
                if (!probe.canEncode(s)) {
                    throw new IllegalArgumentException("第 " + line + " 行的字符「" + s + "」(U+" + String.format("%04X", cp) + ") 无法用 "
                            + charsetName(cs) + " 编码保存，请改用其他字符" + (cs == PvfArchive.CP949 ? "（CP949 只含韩文与部分汉字，中文字符串请写在 *.chn.str 中）" : ""));
                }
                if (Character.isSupplementaryCodePoint(cp)) i++;
            }
            throw new IllegalArgumentException("内容无法用 " + charsetName(cs) + " 编码保存");
        }
    }

    public static String sha256(byte[] b) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
        } catch (Exception e) {
            throw new IllegalStateException(e);
        }
    }

    // =====================================================================
    // 保存 / 撤销
    // =====================================================================

    /** 保存文本修改（或新增文本文件）为待应用变更。返回 null 表示与原文件相同（已撤销该路径的变更）。 */
    public Pending saveText(String path, String content, String charset, String note, String operator) {
        checkFrozen();
        String p = normPath(path);
        if (content == null) throw new IllegalArgumentException("缺少内容");
        byte[] orig = pvf.isLoaded() ? pvf.read(p) : null;
        if (orig != null && isBinary(p, orig)) throw new IllegalArgumentException("「" + p + "」是二进制文件，不允许文本编辑，请使用上传替换");
        if (orig == null && isBinary(p, null)) throw new IllegalArgumentException("「" + p + "」的扩展名属于二进制文件，请使用上传");
        Charset cs = charsetFor(p, charset);
        String text = content;
        if (orig != null) {
            // 原文件全部使用 CRLF 而新内容只有 LF（浏览器文本框会丢掉 \r）时，统一还原为 CRLF
            String o = new String(orig, cs);
            if (o.contains("\r\n") && o.replace("\r\n", "").indexOf('\n') < 0 && text.indexOf('\r') < 0 && text.indexOf('\n') >= 0) {
                text = text.replace("\n", "\r\n");
            }
        }
        byte[] bytes = encodeStrict(text, cs);
        return store(p, bytes, charsetName(cs), orig, note, operator);
    }

    /** 上传二进制（或任意）内容替换/新增文件。 */
    public Pending saveBinary(String path, byte[] bytes, String note, String operator) {
        checkFrozen();
        String p = normPath(path);
        if (bytes == null) throw new IllegalArgumentException("缺少文件内容");
        byte[] orig = pvf.isLoaded() ? pvf.read(p) : null;
        return store(p, bytes, null, orig, note, operator);
    }

    private Pending store(String p, byte[] bytes, String charset, byte[] orig, String note, String operator) {
        if (bytes.length > MAX_SIZE) throw new IllegalArgumentException("文件超过 " + (MAX_SIZE >> 20) + "MB 上限");
        try {
            PvfWriter.encodePath(p);
        } catch (IOException e) {
            throw new IllegalArgumentException(e.getMessage());
        }
        if (orig != null && Arrays.equals(orig, bytes)) {
            jdbc.update("DELETE FROM pvf_pending_edits WHERE client_version = ? AND path = ?", clientVersion, p);
            return null;
        }
        jdbc.update("""
                INSERT INTO pvf_pending_edits (client_version, path, op, content, charset, size, sha256, orig_sha256, note, updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)
                ON DUPLICATE KEY UPDATE op=VALUES(op), content=VALUES(content), charset=VALUES(charset), size=VALUES(size), sha256=VALUES(sha256),
                orig_sha256=VALUES(orig_sha256), note=VALUES(note), updated_by=VALUES(updated_by), updated_at=CURRENT_TIMESTAMP""",
                clientVersion, p, OP_UPSERT, bytes, charset, bytes.length, sha256(bytes), orig == null ? null : sha256(orig), trimNote(note), operator);
        return pending(p);
    }

    /** 标记删除。文件只存在于待应用变更（新增未应用）时直接撤销该新增。返回 null 表示已撤销。 */
    public Pending markDelete(String path, String note, String operator) {
        checkFrozen();
        String p = normPath(path);
        byte[] orig = pvf.isLoaded() ? pvf.read(p) : null;
        if (orig == null) {
            int n = jdbc.update("DELETE FROM pvf_pending_edits WHERE client_version = ? AND path = ?", clientVersion, p);
            if (n == 0) throw new IllegalArgumentException("PVF 中不存在: " + p);
            return null;
        }
        jdbc.update("""
                INSERT INTO pvf_pending_edits (client_version, path, op, content, charset, size, sha256, orig_sha256, note, updated_by) VALUES (?,?,?,NULL,NULL,0,NULL,?,?,?)
                ON DUPLICATE KEY UPDATE op=VALUES(op), content=NULL, charset=NULL, size=0, sha256=NULL, orig_sha256=VALUES(orig_sha256),
                note=VALUES(note), updated_by=VALUES(updated_by), updated_at=CURRENT_TIMESTAMP""",
                clientVersion, p, OP_DELETE, sha256(orig), trimNote(note), operator);
        return pending(p);
    }

    /** 撤销单个变更，返回是否存在。 */
    public boolean discard(String path) {
        checkFrozen();
        return jdbc.update("DELETE FROM pvf_pending_edits WHERE client_version = ? AND path = ?", clientVersion, normPath(path)) > 0;
    }

    private static String trimNote(String note) {
        if (note == null) return null;
        String n = note.trim();
        return n.length() > 255 ? n.substring(0, 255) : n;
    }

    // =====================================================================
    // 查询
    // =====================================================================

    public List<Pending> list() {
        List<Pending> out = new ArrayList<>();
        for (Map<String, Object> r : jdbc.queryForList(
                "SELECT path, op, charset, size, sha256, orig_sha256, note, updated_by, updated_at FROM pvf_pending_edits WHERE client_version = ? ORDER BY updated_at DESC, path",
                clientVersion)) {
            out.add(toPending(r));
        }
        return out;
    }

    public Pending pending(String path) {
        List<Map<String, Object>> l = jdbc.queryForList(
                "SELECT path, op, charset, size, sha256, orig_sha256, note, updated_by, updated_at FROM pvf_pending_edits WHERE client_version = ? AND path = ?",
                clientVersion, normPath(path));
        return l.isEmpty() ? null : toPending(l.get(0));
    }

    public int count() {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM pvf_pending_edits WHERE client_version = ?", Integer.class, clientVersion);
        return n == null ? 0 : n;
    }

    /** 待应用的新内容（删除时为 null）；没有变更时返回 Optional 语义的 null 行。 */
    public byte[] pendingContent(String path) {
        List<byte[]> l = jdbc.query("SELECT content FROM pvf_pending_edits WHERE client_version = ? AND path = ?", (rs, i) -> rs.getBytes(1), clientVersion, normPath(path));
        return l.isEmpty() ? null : l.get(0);
    }

    private Pending toPending(Map<String, Object> r) {
        String p = (String) r.get("path");
        byte[] cur = pvf.isLoaded() ? pvf.read(p) : null;
        String curSha = cur == null ? null : sha256(cur);
        String orig = (String) r.get("orig_sha256");
        boolean conflict = orig == null ? cur != null : !orig.equals(curSha);
        Object ts = r.get("updated_at");
        long at = ts instanceof Timestamp t ? t.getTime() : ts instanceof java.time.LocalDateTime ldt
                ? ldt.atZone(java.time.ZoneId.systemDefault()).toInstant().toEpochMilli() : 0;
        return new Pending(p, (String) r.get("op"), (String) r.get("charset"), ((Number) r.get("size")).intValue(),
                (String) r.get("sha256"), orig, (String) r.get("note"), (String) r.get("updated_by"), at, cur != null, conflict, curSha);
    }

    /** 原文与新文的差异。 */
    public Map<String, Object> diff(String path) {
        String p = normPath(path);
        Pending pd = pending(p);
        if (pd == null) throw new IllegalArgumentException("该文件没有待应用变更: " + p);
        byte[] orig = pvf.isLoaded() ? pvf.read(p) : null;
        byte[] neu = pendingContent(p);
        boolean binary = (orig != null && isBinary(p, orig)) || (neu != null && isBinary(p, neu)) || (pd.charset() == null && OP_UPSERT.equals(pd.op()));
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("path", p);
        m.put("op", pd.op());
        m.put("kind", orig == null ? "add" : OP_DELETE.equals(pd.op()) ? "delete" : "modify");
        m.put("binary", binary);
        m.put("originalSize", orig == null ? null : orig.length);
        m.put("newSize", neu == null ? null : neu.length);
        m.put("originalSha256", orig == null ? null : sha256(orig));
        m.put("newSha256", neu == null ? null : sha256(neu));
        m.put("conflict", pd.conflict());
        m.put("note", pd.note());
        m.put("updatedBy", pd.updatedBy());
        m.put("updatedAt", pd.updatedAt());
        if (binary) {
            m.put("charset", pd.charset());
            m.put("original", null);
            m.put("modified", null);
            m.put("unified", null);
            return m;
        }
        Charset cs = pd.charset() != null ? charsetFor(p, pd.charset()) : PvfService.charsetFor(p);
        String a = orig == null ? "" : new String(orig, cs);
        String b = neu == null ? "" : new String(neu, cs);
        TextDiff.Result d = TextDiff.diff(a, b, "a/" + p, "b/" + p);
        m.put("charset", charsetName(cs));
        m.put("original", orig == null ? null : a);
        m.put("modified", neu == null ? null : b);
        m.put("unified", d.unified());
        m.put("addedLines", d.added());
        m.put("removedLines", d.removed());
        return m;
    }

    /** 应用用：全部变更（含内容）。 */
    List<Change> loadAll() {
        return jdbc.query("SELECT path, op, content, orig_sha256, updated_at FROM pvf_pending_edits WHERE client_version = ? ORDER BY path", (rs, i) -> {
            Timestamp t = rs.getTimestamp(5);
            return new Change(rs.getString(1), rs.getString(2), rs.getBytes(3), rs.getString(4), t == null ? 0 : t.getTime());
        }, clientVersion);
    }

    /** 应用成功后清除已应用的变更（只删除应用期间未被再次修改的）。 */
    int clear(List<Change> applied) {
        int n = 0;
        for (Change c : applied) {
            n += jdbc.update("DELETE FROM pvf_pending_edits WHERE client_version = ? AND path = ? AND (op <> ? OR sha256 <=> ?)",
                    clientVersion, c.path(), OP_UPSERT, c.content() == null ? null : sha256(c.content()));
        }
        return n;
    }
}
