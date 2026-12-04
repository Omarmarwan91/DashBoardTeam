package com.team.dashboard.security;

import java.util.regex.Pattern;

public final class PasswordPolicy {
    // At least 8 chars, 1 uppercase, 1 lowercase, 1 digit, 1 special char
    private static final Pattern STRONG_PW = Pattern.compile(
            "^(?=.*[a-z])(?=.*[A-Z])(?=.*\\d)(?=.*[@$!%*?&#^()_+=\\-])[A-Za-z\\d@$!%*?&#^()_+=\\-]{8,72}$"
    );

    private PasswordPolicy() {}

    public static void validate(String password) {
        if (password == null || !STRONG_PW.matcher(password).matches()) {
            throw new IllegalArgumentException(
                    "الباسورد ضعيف: يجب أن يكون 8 أحرف على الأقل ويحتوي على حرف كبير (A-Z) وحرف صغير (a-z) ورقم ورمز خاص (@#$!%*?&)"
            );
        }
    }
}
