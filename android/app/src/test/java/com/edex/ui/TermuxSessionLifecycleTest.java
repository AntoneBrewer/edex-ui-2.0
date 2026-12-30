package com.edex.ui;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

public class TermuxSessionLifecycleTest {
    @Test public void timeoutClosesStalledChannelAndDoesNotDeliverTwice() throws Exception {
        ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
        ExecutorService listing = Executors.newSingleThreadExecutor();
        ExecutorService terminal = Executors.newSingleThreadExecutor();
        CountDownLatch closed = new CountDownLatch(1);
        AtomicInteger rejected = new AtomicInteger();
        try {
            TermuxListingDeadline deadline = new TermuxListingDeadline(timer, 100,
                closed::countDown, rejected::incrementAndGet);
            Future<Boolean> blocked = listing.submit(() -> {
                if (!closed.await(2, TimeUnit.SECONDS)) return false;
                return !deadline.finish();
            });
            assertEquals("terminal I/O", terminal.submit(() -> "terminal I/O").get(1,TimeUnit.SECONDS));
            assertTrue(blocked.get(2,TimeUnit.SECONDS));
            timer.submit(() -> {}).get(1,TimeUnit.SECONDS);
            assertEquals(1, rejected.get());
            assertFalse(deadline.finish());
        } finally {
            timer.shutdownNow(); listing.shutdownNow(); terminal.shutdownNow();
        }
    }

    @Test public void completedListingDoesNotTimeout() throws Exception {
        ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
        AtomicInteger closes = new AtomicInteger(), rejections = new AtomicInteger();
        try {
            TermuxListingDeadline deadline = new TermuxListingDeadline(timer, 100,
                closes::incrementAndGet, rejections::incrementAndGet);
            assertTrue(deadline.finish());
            timer.schedule(() -> {},200,TimeUnit.MILLISECONDS).get(1,TimeUnit.SECONDS);
            assertEquals(0, closes.get());
            assertEquals(0, rejections.get());
        } finally { timer.shutdownNow(); }
    }

    @Test public void destroyCanFinishQueuedCloseAndReleasesOnlyOnce() {
        TermuxSessionLifecycle life = new TermuxSessionLifecycle();
        AtomicInteger closes = new AtomicInteger(), releases = new AtomicInteger();
        assertTrue(life.beginClose());
        assertTrue(life.isClosing());
        assertFalse(life.beginClose());
        assertEquals(0,releases.get()); // remains owned until actual cleanup
        life.finish(closes::incrementAndGet,releases::incrementAndGet);
        life.finish(closes::incrementAndGet,releases::incrementAndGet);
        assertEquals(1,closes.get());
        assertEquals(1,releases.get());
    }
}
