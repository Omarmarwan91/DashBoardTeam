package com.team.dashboard.security;

import jakarta.servlet.*;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.servlet.http.HttpSession;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.util.Set;



@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class SecurityHeadersFilter implements Filter {

    private static final Set<String> SAFE_METHODS = Set.of("GET", "HEAD", "OPTIONS");

    @Override
    public void doFilter(ServletRequest req, ServletResponse res, FilterChain chain)
            throws IOException, ServletException {
        HttpServletRequest request = (HttpServletRequest) req;
        HttpServletResponse response = (HttpServletResponse) res;

        // Defense-in-depth HTTP Security Headers
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("X-Frame-Options", "DENY");
        response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
        response.setHeader("Content-Security-Policy",
                "default-src 'self'; " +
                "script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; " +
                "style-src 'self' 'unsafe-inline'; " +
                "connect-src 'self' ws: wss:; " +
                "img-src 'self' data:; " +
                "frame-ancestors 'none';");

        String path = request.getRequestURI();
        // CSRF Token verification on state-changing API endpoints (except initial login)
        if (path.startsWith("/api/") && !path.equals("/api/auth/login") && !SAFE_METHODS.contains(request.getMethod())) {
            HttpSession session = request.getSession(false);
            if (session != null && session.getAttribute("csrfToken") != null) {
                String expected = (String) session.getAttribute("csrfToken");
                String provided = request.getHeader("X-CSRF-TOKEN");
                if (provided == null || !expected.equals(provided)) {
                    response.setStatus(HttpServletResponse.SC_FORBIDDEN);
                    response.setContentType("application/json;charset=UTF-8");
                    return;
                }
            }
        }

        chain.doFilter(req, res);
    }
}
