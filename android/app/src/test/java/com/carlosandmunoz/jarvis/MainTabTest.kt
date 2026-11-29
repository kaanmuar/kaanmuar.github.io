package com.carlosandmunoz.jarvis

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** MainActivity.tabOf via DeepLink.tab (#4537). Uses the Uri-free overload (android.net.Uri is not mocked on JVM). */
class MainTabTest {
    @Test fun extraTabIsRouted() {
        assertEquals("products:geo", DeepLink.tab("geo", null as String?, null))
        assertEquals("systems", DeepLink.tab("systems", null, null))
    }

    @Test fun jarvisUriUsesLastSegment() {
        assertEquals("systems", DeepLink.tab(null, "jarvis", "systems"))
        assertEquals("products:geo", DeepLink.tab(null, "jarvis", "geo"))
    }

    @Test fun nonJarvisUriDefaultsOverview() {
        assertEquals("overview", DeepLink.tab(null, "https", "example.com"))
    }

    @Test fun missingExtraAndDataIsNull() {
        assertNull(DeepLink.tab(null, null, null))
    }

    @Test fun extraWinsOverUri() {
        assertEquals("overview", DeepLink.tab("overview", "jarvis", "geo"))
    }
}
