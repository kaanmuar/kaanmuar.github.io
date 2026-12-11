package com.carlosandmunoz.jarvis

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Resume refresh TTL gate (#2676 / #4537). */
class JarvisViewModelStaleTest {
    private val now = 1_700_000_000_000L
    private val ttl = JarvisViewModel.STALE_MS

    @Test fun skipsInsideTtl() {
        assertFalse(JarvisViewModel.isSnapshotStale(true, false, now, now + ttl - 1, ttl))
    }

    @Test fun runsAtOrPastTtl() {
        assertTrue(JarvisViewModel.isSnapshotStale(true, false, now, now + ttl, ttl))
        assertTrue(JarvisViewModel.isSnapshotStale(true, false, now, now + ttl + 1, ttl))
    }

    @Test fun signedOutOrLoadingOrMissingNeverRefreshesWrongly() {
        assertFalse(JarvisViewModel.isSnapshotStale(false, false, now, now + ttl, ttl))
        assertFalse(JarvisViewModel.isSnapshotStale(true, true, now, now + ttl, ttl))
        assertTrue(JarvisViewModel.isSnapshotStale(true, false, 0, now, ttl))
    }
}
