package com.carlosandmunoz.jarvis

import com.carlosandmunoz.jarvis.push.Push
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/** Push action JSON + kind constants (#4537). */
class PushTest {
    @Test fun buttons_parsesActLabelInputTabUrl() {
        val data = mapOf(
            "actions" to """[{"act":"approve","label":"Do it","input":"Reply…","tab":"hub","url":"https://qa-lab.co/x"}]"""
        )
        val b = Push.buttons(data).single()
        assertEquals("approve", b.act)
        assertEquals("Do it", b.label)
        assertEquals("Reply…", b.input)
        assertEquals("hub", b.tab)
        assertEquals("https://qa-lab.co/x", b.url)
    }

    @Test fun buttons_skipsMissingActAndCapsAtThree() {
        val data = mapOf(
            "actions" to """[
              {"label":"no-act"},
              {"act":"a","label":"1"},
              {"act":"b","label":"2"},
              {"act":"c","label":"3"},
              {"act":"d","label":"4"}
            ]"""
        )
        assertEquals(listOf("a", "b", "c"), Push.buttons(data).map { it.act })
    }

    @Test fun buttons_corruptOrMissing_returnsEmpty() {
        assertTrue(Push.buttons(emptyMap()).isEmpty())
        assertTrue(Push.buttons(mapOf("actions" to "{not-json")).isEmpty())
        assertTrue(Push.buttons(mapOf("actions" to "null")).isEmpty())
    }

    @Test fun kindConstants_matchRegisterDeviceKinds() {
        assertEquals(
            listOf(
                Push.ALERTS, Push.BRIEFING, Push.MONEY, Push.REVIEWS, Push.OUTREACH,
                Push.INBOX, Push.DESK, Push.SOCIAL, Push.CODES, Push.ENGAGEMENT, Push.HOURLY
            ),
            listOf("alerts", "briefing", "money", "reviews", "outreach", "inbox", "desk", "social", "codes", "engagement", "hourly")
        )
    }
}
