package com.edex.ui;

import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/** Exactly one outcome, even if a listing finishes at the same time as its deadline. */
final class TermuxListingDeadline {
    private final AtomicBoolean complete = new AtomicBoolean();
    private final ScheduledFuture<?> timeout;

    TermuxListingDeadline(ScheduledExecutorService timer, long timeoutMillis,
                           Runnable closeChannel, Runnable onTimeout) {
        timeout = timer.schedule(() -> {
            if (complete.compareAndSet(false, true)) {
                try { closeChannel.run(); }
                finally { onTimeout.run(); }
            }
        }, timeoutMillis, TimeUnit.MILLISECONDS);
    }

    boolean finish() {
        if (!complete.compareAndSet(false, true)) return false;
        timeout.cancel(false);
        return true;
    }
}
