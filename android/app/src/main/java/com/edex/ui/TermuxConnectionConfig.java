package com.edex.ui;

final class TermuxConnectionConfig {
    static final String HOST = "127.0.0.1";
    static final int PORT = 8022;

    static String knownHosts(String user, String password, String key) {
        String[] parts = key.trim().split("\\s+");
        if (!user.matches("[A-Za-z0-9_.-]{1,64}") || password.isEmpty() ||
            password.length() > 1024 || parts.length < 2 ||
            !parts[0].equals("ecdsa-sha2-nistp256") ||
            !parts[1].matches("[A-Za-z0-9+/=]{60,512}")) {
            throw new IllegalArgumentException("Enter the Termux username, password and ECDSA public host key");
        }
        return "[" + HOST + "]:" + PORT + " " + parts[0] + " " + parts[1] + "\n";
    }

    static String literalSftpPath(String path) {
        return path.replace("\\", "\\\\").replace("*", "\\*").replace("?", "\\?");
    }

    static int dimension(Integer value, int fallback) {
        return Math.max(2, Math.min(500, value == null ? fallback : value));
    }
}
