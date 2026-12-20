package com.dnfcn.server.script;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * 标注在类上：该类「自身声明的」全部 public 字段与方法对 JS 脚本可见（不含 Object/父类方法，
 * 因此脚本无法通过 getClass() 等途径逃逸到任意 Java 反射）。
 * 用于 PVF 静态对象、数据集合等需要直接给脚本访问的 Java 类型。
 */
@Retention(RetentionPolicy.RUNTIME)
@Target(ElementType.TYPE)
public @interface ScriptExposed {
}
