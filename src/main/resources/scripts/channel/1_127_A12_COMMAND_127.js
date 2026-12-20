// @kind protocol
// @scope channel
// @cls 1
// @id 127
// @name A12_COMMAND_127
// @title 客户端遥测 127
// @category 系统
// @desc 客户端周期性心跳/遥测包（C# DispatchPacket 中 39/41/127/133 静默接收），不需要回包。保留脚本以免刷“未实现协议”日志；需要分析时可在这里 log.debug(pkt.hex())。

function handle(s, pkt) {
  // 静默
}