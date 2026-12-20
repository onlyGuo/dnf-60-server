package com.dnfcn.server;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * DNF 国服 60 版本服务端入口。
 * <p>
 * 进程内包含：Netty 网关/频道/UDP 服务、GraalJS 协议脚本引擎、PVF 资源、MySQL 持久化、
 * Web 控制台 REST 接口、前台门户与客户端更新服务。
 */
@SpringBootApplication
@ConfigurationPropertiesScan
@EnableScheduling
public class DnfServerApplication {

    public static void main(String[] args) {
        // GraalJS 在普通 JDK 上以解释模式运行，关闭对应提示
        System.setProperty("polyglot.engine.WarnInterpreterOnly", "false");
        SpringApplication.run(DnfServerApplication.class, args);
    }
}
