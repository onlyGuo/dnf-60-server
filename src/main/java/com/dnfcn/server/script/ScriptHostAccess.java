package com.dnfcn.server.script;

import org.graalvm.polyglot.HostAccess;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.config.BeanDefinition;
import org.springframework.context.annotation.ClassPathScanningCandidateComponentProvider;
import org.springframework.core.type.filter.AnnotationTypeFilter;

import java.lang.reflect.Field;
import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.ArrayList;
import java.util.List;

/**
 * 构建脚本的宿主访问策略：只放行 {@link ScriptExposed} 类自身声明的 public 成员，
 * 以及 PacketReader / PacketWriter、集合与数组访问。脚本无法访问任意 Java 类。
 */
public final class ScriptHostAccess {

    private static final Logger log = LoggerFactory.getLogger(ScriptHostAccess.class);

    private ScriptHostAccess() {}

    public static HostAccess build() {
        HostAccess.Builder b = HostAccess.newBuilder()
                .allowAccessAnnotatedBy(HostAccess.Export.class)
                .allowArrayAccess(true)
                .allowListAccess(true)
                .allowMapAccess(true)
                .allowIterableAccess(true)
                .allowIteratorAccess(true)
                .allowBufferAccess(true)
                .allowAccessInheritance(false);
        List<Class<?>> classes = new ArrayList<>();
        classes.add(com.dnfcn.server.script.api.PacketReader.class);
        classes.add(com.dnfcn.server.script.api.PacketWriter.class);
        ClassPathScanningCandidateComponentProvider scanner = new ClassPathScanningCandidateComponentProvider(false);
        scanner.addIncludeFilter(new AnnotationTypeFilter(ScriptExposed.class));
        for (BeanDefinition bd : scanner.findCandidateComponents("com.dnfcn.server")) {
            try {
                classes.add(Class.forName(bd.getBeanClassName()));
            } catch (ClassNotFoundException e) {
                log.warn("无法加载脚本可见类 {}", bd.getBeanClassName());
            }
        }
        // 内部类（record 等）不会被扫描到：递归放行带注解的嵌套类
        List<Class<?>> nested = new ArrayList<>();
        for (Class<?> c : classes) for (Class<?> n : c.getDeclaredClasses()) if (n.isAnnotationPresent(ScriptExposed.class)) nested.add(n);
        classes.addAll(nested);
        int members = 0;
        for (Class<?> c : classes) {
            if (!Modifier.isPublic(c.getModifiers())) continue;
            for (Method m : c.getDeclaredMethods()) {
                if (Modifier.isPublic(m.getModifiers()) && !m.isSynthetic() && !m.isBridge()) {
                    b.allowAccess(m);
                    members++;
                }
            }
            for (Field f : c.getDeclaredFields()) {
                if (Modifier.isPublic(f.getModifiers())) {
                    b.allowAccess(f);
                    members++;
                }
            }
        }
        // 数据集合类：RowSet / KvStore / FlagSet 也带 @ScriptExposed（见各类注解）
        log.info("脚本宿主访问：放行 {} 个类、{} 个成员", classes.size(), members);
        return b.build();
    }
}
