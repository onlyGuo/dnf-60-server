// 每个 JS 上下文启动时执行一次：提供 require / log / console / 常量等公共设施。
// （文件名以下划线开头，不会作为脚本导入数据库。）
(function (g) {
  'use strict';

  // ---------------- 公共库加载（CommonJS 语义，支持循环引用） ----------------
  const modules = new Map();
  g.require = function require(name) {
    const cached = modules.get(name);
    if (cached) return cached.exports;
    const factory = __host_loadLib(name);
    if (!factory) throw new Error('找不到公共库: ' + name + '（请在协议管理 → 公共库中创建）');
    const module = { exports: {} };
    modules.set(name, module);
    try {
      factory(module, module.exports);
    } catch (e) {
      modules.delete(name);
      throw e;
    }
    return module.exports;
  };
  g.__resetModules = function () { modules.clear(); };

  // ---------------- 日志 ----------------
  function fmt(v) {
    if (typeof v === 'string') return v;
    if (v === undefined) return 'undefined';
    if (v === null) return 'null';
    if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'bigint') return String(v);
    if (v instanceof Error) return v.stack || String(v);
    try {
      const s = JSON.stringify(v);
      return s === undefined ? String(v) : s;
    } catch (e) {
      return String(v);
    }
  }
  const mk = (level) => (...args) => __log(level, args.map(fmt).join(' '));
  g.log = Object.freeze({ debug: mk('DEBUG'), info: mk('INFO'), warn: mk('WARN'), error: mk('ERROR') });
  g.console = Object.freeze({ log: g.log.info, info: g.log.info, debug: g.log.debug, warn: g.log.warn, error: g.log.error });

  // 控制台求值结果格式化
  g.__inspect = function (v) {
    if (typeof v === 'function') return '[Function ' + (v.name || 'anonymous') + ']';
    return fmt(v);
  };

  // ---------------- 常量 ----------------
  g.CLS = Object.freeze({ NOTIFY: 0, COMMAND: 1 });

  // ---------------- 小工具 ----------------
  /** 断言：条件不成立时抛出错误（中止本次协议处理）。 */
  g.assert = function (cond, msg) {
    if (!cond) throw new Error(msg || '断言失败');
  };
})(globalThis);
