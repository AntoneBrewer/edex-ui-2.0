package com.edex.ui;

import java.util.concurrent.atomic.AtomicBoolean;

/** Closing is distinct from cleanup; a queued close remains owned until cleanup finishes. */
final class TermuxSessionLifecycle {
    private final AtomicBoolean closing = new AtomicBoolean();
    private final AtomicBoolean cleanupStarted = new AtomicBoolean();

    boolean beginClose() { return closing.compareAndSet(false, true); }
    boolean isClosing() { return closing.get(); }

    void finish(Runnable close, Runnable release) {
        closing.set(true);
        if (!cleanupStarted.compareAndSet(false, true)) return;
        try { close.run(); }
        finally { release.run(); }
    }
}
