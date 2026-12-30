package com.carlosandmunoz.jarvis

import com.carlosandmunoz.jarvis.data.JSON
import com.carlosandmunoz.jarvis.home.Ongoing
import com.carlosandmunoz.jarvis.home.StatusCharts
import com.carlosandmunoz.jarvis.home.StatusCharts.Kind
import com.carlosandmunoz.jarvis.home.StatusCharts.Tone
import java.time.LocalDate
import java.time.ZoneId
import kotlinx.serialization.json.JsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class StatusChartsTest {
    private fun json(s: String) = JSON.parseToJsonElement(s) as JsonObject
    private val today = LocalDate.parse("2026-12-29")
    private val zone = ZoneId.of("America/Bogota")
    private fun slides(s: String, show: Set<Kind> = Kind.of(null)) = StatusCharts.slides(json(s), show, today, zone)

    private fun hours(vararg n: Pair<Int, Int>) = n.mapIndexed { i, (all, bad) -> """{"at":"2026-12-29T%02d:00:00Z","n":$all,"errors":$bad}""".format(i) }.joinToString(",", """{"hours":[""", "]}")

    @Test fun activityStacksErrorsOnTheOtherEvents() {
        val s = slides("""{"activity":${hours(4 to 0, 6 to 1, 0 to 0, 3 to 1)}}""").single()
        assertEquals("13 events", s.value)
        assertEquals("2 errors", s.note)
        assertEquals(Tone.BAD, s.tone)
        assertEquals(listOf(4.0, 5.0, 0.0, 2.0), s.values)
        assertEquals(listOf("7 PM", "8 PM", "9 PM", "10 PM", "Now"), s.axis)
        assertEquals(Tone.GOOD, slides("""{"activity":${hours(4 to 0, 6 to 0)}}""").single().tone)
    }

    @Test fun dailyChartsNameTheDayBeforeInsteadOfAPercent() {
        val s = slides("""{"external":{"money":{"ok":true,"daily":[{"date":"2026-12-27","usd":29},{"date":"2026-12-28","usd":58},{"date":"2026-12-29","usd":87}]}}}""").single()
        assertEquals(listOf("Revenue", "$87", "yesterday $58"), listOf(s.label, s.value, s.note))
        assertEquals(listOf("Sun", "Mon", "Today"), s.axis)
        val late = slides("""{"external":{"money":{"ok":true,"daily":[{"date":"2026-12-27","usd":29},{"date":"2026-12-28","usd":58}]}}}""").single()
        assertEquals(listOf("Revenue, Mon", "$58", "Sun $29"), listOf(late.label, late.value, late.note))
    }

    @Test fun leavesOutChartsWithNothingToShow() {
        assertTrue(slides("{}").isEmpty())
        assertTrue(slides("""{"activity":${hours(0 to 0, 0 to 0)},"external":{"money":{"ok":true,"daily":[{"date":"2026-12-28","usd":0},{"date":"2026-12-29","usd":0}]}}}""").isEmpty())
        assertTrue(slides("""{"external":{"money":{"ok":true,"daily":[{"date":"2026-12-29","usd":9}]}}}""").isEmpty())
    }

    private val full = """{"readiness":94,"briefing":[{"level":"warn","text":"TLS expires in 9 days"}],
        "connections":[{"state":"ok"},{"state":"down"}],
        "activity":%s,
        "products":{"review":{"kpis":[{"value":14}],"series":{"labels":["2026-12-28","2026-12-29"],"values":[16,14]}}},
        "external":{"uptime":{"pages":[{"ok":true}]},"money":{"ok":true,"revenue":{"usd":87,"count":3},"daily":[{"date":"2026-12-28","usd":58},{"date":"2026-12-29","usd":87}]}}}"""

    @Test fun newErrorsThenTodaysSalesComeFirst() {
        val calm = full.format(hours(1 to 1, 2 to 0, 2 to 0))
        assertEquals(listOf(Kind.REVENUE, Kind.ACTIVITY, Kind.VISITORS, Kind.REVIEWS), slides(calm).map { it.kind })
        val bad = full.format(hours(1 to 0, 2 to 1, 2 to 0))
        assertEquals(listOf(Kind.ACTIVITY, Kind.REVENUE, Kind.VISITORS, Kind.REVIEWS), slides(bad).map { it.kind })
        assertEquals(listOf(Kind.REVIEWS), slides(bad, setOf(Kind.REVIEWS)).map { it.kind })
    }

    @Test fun cardKeepsThreeRingsAboveTheCharts() {
        val card = Ongoing.content(json(full.format(hours(1 to 0, 2 to 0))), null, 0L, 0, day = today).card!!
        assertEquals(listOf("Readiness" to "1 warning", "Uptime" to "All up", "Online" to "1 of 2"), card.gauges.map { it.label to it.detail })
        assertEquals(4, card.slides.size)
        assertTrue(Ongoing.content(json(full.format(hours(1 to 0, 2 to 0))), null, 0L, 0, charts = emptySet()).card!!.slides.isEmpty())
    }

    @Test fun chartSwitchesAreKept() {
        assertEquals(Kind.entries.toSet(), Kind.of(null))
        assertEquals(emptySet<Kind>(), Kind.of(""))
        assertEquals(setOf(Kind.ACTIVITY, Kind.REVENUE), Kind.of(Kind.encode(setOf(Kind.ACTIVITY, Kind.REVENUE)) + ",gone"))
    }
}
