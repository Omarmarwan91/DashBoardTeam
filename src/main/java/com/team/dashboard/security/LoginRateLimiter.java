package com.team.dashboard.security;

import org.springframework.stereotype.Component;

import java.time.Instant;
import java.util.concurrent.ConcurrentHashMap;

@Component
public class LoginRateLimiter {
    private static final int MAX_ATTEMPTS = 5;
    private static final long LOCK_SECONDS = 15 * 60; // 15 minutes

    private static class AttemptInfo {
        int count;
        Instant lockedUntil;
    }

    private final ConcurrentHashMap<String, AttemptInfo> attempts = new ConcurrentHashMap<>();

    public void checkAllowed(String key) {
        AttemptInfo info = attempts.get(key);
        if (info != null && info.lockedUntil != null) {
            if (Instant.now().isBefore(info.lockedUntil)) {
                long minsLeft = Math.max(1, (info.lockedUntil.getEpochSecond() - Instant.now().getEpochSecond()) / 60);
                throw new IllegalStateException("تم حظر المحاولات مؤقتاً لكثرة الإدخال الخاطئ. حاول بعد " + minsLeft + " دقيقة.");
            } else {
                attempts.remove(key);
            }
        }
    }

    public void recordFailure(String key) {
        attempts.compute(key, (k, info) -> {
            if (info == null) info = new AttemptInfo();
            info.count++;
            if (info.count >= MAX_ATTEMPTS) {
                info.lockedUntil = Instant.now().plusSeconds(LOCK_SECONDS);
            }
            return info;
        });
    }

    public void recordSuccess(String key) {
        attempts.remove(key);
    }
}
