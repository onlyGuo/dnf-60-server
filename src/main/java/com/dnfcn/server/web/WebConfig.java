package com.dnfcn.server.web;

import com.dnfcn.server.auth.AuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.ResourceHandlerRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.resource.PathResourceResolver;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

/**
 * Web 配置：令牌鉴权拦截器 + 前端单页应用（webui/dist 或打包进 classpath:static）。
 */
@Configuration
public class WebConfig implements WebMvcConfigurer {

    public static final String ATTR_TOKEN = "dnf.token";

    private final AuthService auth;

    public WebConfig(AuthService auth) {
        this.auth = auth;
    }

    /** Web 令牌鉴权拦截器（/mcp 不经过这里，使用 MCP 令牌，见 com.dnfcn.server.mcp.McpController）。 */
    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest req, HttpServletResponse resp, Object handler) throws IOException {
                String raw = req.getHeader("Authorization");
                String tokenValue = null;
                if (raw != null && raw.startsWith("Bearer ")) tokenValue = raw.substring(7).trim();
                if (tokenValue == null) tokenValue = req.getParameter("token");
                AuthService.Token t = auth.token(tokenValue);
                if (t != null) req.setAttribute(ATTR_TOKEN, t);
                if (!(handler instanceof HandlerMethod hm)) return true;
                RequireRole rr = hm.getMethodAnnotation(RequireRole.class);
                if (rr == null) rr = hm.getBeanType().getAnnotation(RequireRole.class);
                if (rr == null) return true;
                if (t == null) return deny(resp, 401, "请先登录");
                if (t.role() < rr.value()) return deny(resp, 403, "权限不足");
                return true;
            }
        }).addPathPatterns("/api/**", "/download/**", "/gm/**");
    }

    private static boolean deny(HttpServletResponse resp, int code, String msg) throws IOException {
        resp.setStatus(code);
        resp.setContentType("application/json;charset=UTF-8");
        resp.getOutputStream().write(("{\"error\":\"" + msg + "\"}").getBytes(StandardCharsets.UTF_8));
        return false;
    }

    /** 根路径交给前端首页（资源处理器不接受空路径）。 */
    @Override
    public void addViewControllers(org.springframework.web.servlet.config.annotation.ViewControllerRegistry registry) {
        registry.addViewController("/").setViewName("forward:/index.html");
        registry.addViewController("/webplay").setViewName("redirect:/webplay/");
        registry.addViewController("/webplay/").setViewName("forward:/webplay/index.html");
    }

    /** 前端：优先使用 ./webui/dist（开发构建），否则 classpath:static；未知路径回退 index.html（前端路由）。
     *  /webplay/** 提供 WebGL2 + Wasm 网页端客户端；
     *  /api、/download、/mcp、/.well-known 下的未知路径不回退（返回 404），避免 MCP 客户端的 OAuth 探测拿到 HTML。 */
    @Override
    public void addResourceHandlers(ResourceHandlerRegistry registry) {
        Path webplay = Path.of("web-client", "dist").toAbsolutePath();
        if (Files.isDirectory(webplay)) {
            registry.addResourceHandler("/webplay/**")
                    .addResourceLocations(webplay.toUri().toString());
        }
        Path dist = Path.of("webui", "dist").toAbsolutePath();
        String location = Files.isDirectory(dist) ? dist.toUri().toString() : "classpath:/static/";
        registry.addResourceHandler("/**")
                .addResourceLocations(location)
                .resourceChain(true)
                .addResolver(new PathResourceResolver() {
                    @Override
                    protected Resource getResource(String resourcePath, Resource loc) throws IOException {
                        Resource r = loc.createRelative(resourcePath);
                        if (r.exists() && r.isReadable()) return r;
                        if (resourcePath.startsWith("api/") || resourcePath.startsWith("download/") || resourcePath.startsWith("webplay/")
                                || resourcePath.startsWith(".well-known/") || resourcePath.equals("mcp") || resourcePath.startsWith("mcp/")) return null;
                        Resource index = loc.createRelative("index.html");
                        if (index.exists()) return index;
                        Path p = dist.resolve("index.html");
                        if (Files.exists(p)) return new FileSystemResource(p);
                        ClassPathResource cp = new ClassPathResource("static/index.html");
                        return cp.exists() ? cp : null;
                    }
                });
    }
}
