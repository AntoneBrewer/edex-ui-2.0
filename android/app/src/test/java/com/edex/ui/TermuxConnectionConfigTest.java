package com.edex.ui;

import org.junit.Test;
import static org.junit.Assert.*;

public class TermuxConnectionConfigTest {
    private final String fixture = "ecdsa-sha2-nistp256 " + "A".repeat(80) + " public comment";
    
    @Test public void pinsLoopbackAndDiscardsPublicKeyComment() {
        assertEquals("[127.0.0.1]:8022 ecdsa-sha2-nistp256 " + "A".repeat(80) + "\n",
            TermuxConnectionConfig.knownHosts("u0_a123", "test-password", fixture));
    }
    @Test(expected = IllegalArgumentException.class)
    public void rejectsMissingKey() { TermuxConnectionConfig.knownHosts("u0_a123", "test-password", ""); }
    @Test(expected = IllegalArgumentException.class)
    public void rejectsInvalidUsername() { TermuxConnectionConfig.knownHosts("user host", "test-password", fixture); }
    @Test(expected = IllegalArgumentException.class)
    public void rejectsMissingPassword() { TermuxConnectionConfig.knownHosts("u0_a123", "", fixture); }
    @Test public void escapesLiteralSftpGlobCharacters() {
        assertEquals("/logs\\*/a\\?/b\\\\c", TermuxConnectionConfig.literalSftpPath("/logs*/a?/b\\c"));
        assertEquals("/plain path/..", TermuxConnectionConfig.literalSftpPath("/plain path/.."));
    }
    @Test public void boundsPtyDimensions() {
        assertEquals(2, TermuxConnectionConfig.dimension(-1, 80));
        assertEquals(500, TermuxConnectionConfig.dimension(10000, 80));
        assertEquals(80, TermuxConnectionConfig.dimension(null, 80));
    }
}
