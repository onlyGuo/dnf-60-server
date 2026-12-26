// @kind protocol
// @scope channel
// @cls 1
// @id 207
// @name CLIENT_STATISTICS
// @title 客户端性能统计上报
// @category 系统
// @desc 2011 国服 A12 客户端性能与运行状态遥测包（DNF.exe sub_E1DC80：24 字节硬件/启动头 + 6×56 字节帧率耗时采样 + 1+N×3 字节副本记录，AES 对齐后 368 字节），客户端无回包处理器，静默接收以免刷“未实现协议”告警。

function handle(s, pkt) {
  // 静默接收单向遥测包
}
