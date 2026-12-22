-- =====================================================================
-- V8：默认激活第十二章 A12（ch12）
-- 全新部署时默认激活 ch12，ch5 保持内置且可随时在控制台切换回去。
-- =====================================================================

UPDATE client_versions SET active = 0, remark = '内置版本' WHERE code = 'ch5';
UPDATE client_versions SET active = 1, remark = '内置版本（默认激活）' WHERE code = 'ch12';
