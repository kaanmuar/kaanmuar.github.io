package com.carlosandmunoz.jarvis.home

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.os.Build
import android.view.View
import android.widget.RemoteViews
import androidx.core.content.ContextCompat
import com.carlosandmunoz.jarvis.R
import com.carlosandmunoz.jarvis.data.at
import com.carlosandmunoz.jarvis.data.doubles
import com.carlosandmunoz.jarvis.data.fmt
import com.carlosandmunoz.jarvis.data.isOk
import com.carlosandmunoz.jarvis.data.num
import com.carlosandmunoz.jarvis.data.obj
import com.carlosandmunoz.jarvis.data.objs
import com.carlosandmunoz.jarvis.data.str
import com.carlosandmunoz.jarvis.data.strings
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.serialization.json.JsonObject

/**
 * The charts in the status notification (#5473): the rings stay on top and one chart at a time slides below them. A
 * ViewFlipper in the shade turns the slides, so the app never wakes for it; new data redraws them with the notification.
 */
object StatusCharts {
    const val KEY = "ongoing.charts"
    private const val SHOWN_DAYS = 7
    private const val RECENT_HOURS = 2

    enum class Kind(val key: String, val title: String, val hint: String) {
        ACTIVITY("activity", "Activity", "Events and errors per hour, last 24 hours"),
        VISITORS("visitors", "Visitors", "Site visits per day"),
        REVENUE("revenue", "Revenue", "Sales per day"),
        REVIEWS("reviews", "Reviews run", "URL reviews per day");

        companion object {
            /** Every chart until one is turned off; an empty value means all are off. */
            fun of(saved: String?): Set<Kind> = saved?.split(",")?.let { k -> entries.filter { it.key in k }.toSet() } ?: entries.toSet()
            fun encode(kinds: Set<Kind>) = kinds.joinToString(",") { it.key }
        }
    }

    enum class Tone { PLAIN, GOOD, BAD }

    /** One ring above the charts, with its value in words. */
    data class Gauge(val pct: Int, val label: String, val detail: String, val color: Int)

    /** [errors] stack on [values] in pink; [axis] is spread evenly under the chart. */
    data class Slide(
        val kind: Kind, val label: String, val value: String, val note: String, val tone: Tone,
        val values: List<Double>, val axis: List<String>, val color: Int, val errors: List<Double> = emptyList(), val line: Boolean = false,
    )

    /** The charts with something to show. New errors bring Activity to the front, and a sale today brings Revenue. */
    fun slides(snap: JsonObject, show: Set<Kind>, today: LocalDate, zone: ZoneId): List<Slide> {
        val money = snap.obj("external").obj("money")?.takeIf { it.isOk() }.objs("daily")
        val review = snap.obj("products").obj("review").obj("series")
        val all = listOfNotNull(
            activity(snap, zone),
            visits(snap)?.let { (days, values) -> daily(Kind.VISITORS, days, values, today, Art.CYAN, line = true) { fmt(it, 0) } },
            daily(Kind.REVENUE, money.map { it.str("date").orEmpty() }, money.map { it.num("usd") ?: 0.0 }, today, GREEN) { "$" + fmt(it, 0) },
            daily(Kind.REVIEWS, review.at("labels").strings(), review.at("values").doubles(), today, Art.VIOLET) { fmt(it, 0) },
        ).filter { it.kind in show }
        return all.sortedByDescending {
            when {
                it.kind == Kind.ACTIVITY && it.errors.takeLast(RECENT_HOURS).sum() > 0 -> 2
                it.kind == Kind.REVENUE && it.label == Kind.REVENUE.title && it.values.last() > 0 -> 1
                else -> 0
            }
        }
    }

    private fun visits(snap: JsonObject): Pair<List<String>, List<Double>>? {
        val site = Home.siteVisits(snap)
        if (site != null) {
            val days = listOf("cv", "studio", "lab", "review").map { snap.obj("products").obj(it).obj("series").at("labels").strings() }.maxBy { it.size }
            return days to site.series
        }
        val ga = snap.obj("external").obj("ga4")?.takeIf { it.isOk() }.objs("daily")
        return ga.map { it.str("date").orEmpty() } to ga.map { it.num("sessions") ?: 0.0 }
    }

    private fun activity(snap: JsonObject, zone: ZoneId): Slide? {
        val hours = snap.obj("activity").objs("hours")
        val values = hours.map { it.num("n") ?: 0.0 }
        val errors = hours.map { it.num("errors") ?: 0.0 }
        if (hours.size < 2 || values.sum() == 0.0) return null
        val clock = DateTimeFormatter.ofPattern("h a", Locale.US).withZone(zone)
        val marks = (0 until 4).map { it * hours.size / 4 }.map { i -> runCatching { clock.format(Instant.parse(hours[i].str("at").orEmpty())) }.getOrDefault("") }
        val bad = errors.sum().toInt()
        // n counts the errors too; the pink part is stacked on the rest.
        return Slide(Kind.ACTIVITY, "Activity, 24 h", Home.plural(values.sum().toInt(), "event"), if (bad == 0) "no errors" else Home.plural(bad, "error"),
            if (bad == 0) Tone.GOOD else Tone.BAD, values.zip(errors) { n, e -> max(0.0, n - e) }, marks + "Now", Art.CYAN, errors)
    }

    /**
     * The last days of a series, headed by its newest one. The note names the day before rather than a percent: today is
     * still open, so a percent would show a drop every morning. Null without two days, or with nothing in any of them.
     */
    private fun daily(kind: Kind, days: List<String>, values: List<Double>, today: LocalDate, color: Int, line: Boolean = false, text: (Double) -> String): Slide? {
        val rows = days.zip(values).mapNotNull { (d, v) -> runCatching { LocalDate.parse(d.take(10)) }.getOrNull()?.let { it to v } }.takeLast(SHOWN_DAYS)
        if (rows.size < 2 || rows.all { it.second == 0.0 }) return null
        val (last, now) = rows.last()
        val (before, prior) = rows[rows.size - 2]
        val everyDay = ChronoUnit.DAYS.between(before, last) == 1L
        val name = DateTimeFormatter.ofPattern(if (everyDay) "EEE" else "MMM d", Locale.US)
        val current = last == today
        val label = if (current) kind.title else kind.title + ", " + name.format(last)
        val note = (if (current && everyDay) "yesterday" else name.format(before)) + " " + text(prior)
        return Slide(kind, label, text(now), note, Tone.PLAIN, rows.map { it.second },
            rows.dropLast(1).map { name.format(it.first) } + if (current) "Today" else name.format(last), color, line = line)
    }

    private val GAUGE_BOXES = intArrayOf(R.id.gauge_box1, R.id.gauge_box2, R.id.gauge_box3)
    private val GAUGE_RINGS = intArrayOf(R.id.gauge_ring1, R.id.gauge_ring2, R.id.gauge_ring3)
    private val GAUGE_VALUES = intArrayOf(R.id.gauge_value1, R.id.gauge_value2, R.id.gauge_value3)
    private val GAUGE_LABELS = intArrayOf(R.id.gauge_label1, R.id.gauge_label2, R.id.gauge_label3)
    private val GAUGE_DETAILS = intArrayOf(R.id.gauge_detail1, R.id.gauge_detail2, R.id.gauge_detail3)

    fun views(context: Context, card: StatusCard.Card, big: Boolean): RemoteViews {
        val v = RemoteViews(context.packageName, if (big) R.layout.notification_charts_big else R.layout.notification_charts)
        val ring = ((if (big) 38 else 44) * context.resources.displayMetrics.density).roundToInt()
        for (i in 0 until if (big) GAUGE_BOXES.size else 1) {
            val g = card.gauges.getOrNull(i)
            v.setViewVisibility(GAUGE_BOXES[i], if (g == null) View.GONE else View.VISIBLE)
            if (g == null) continue
            v.setImageViewBitmap(GAUGE_RINGS[i], StatusCard.gauge(g.pct, g.color, ring))
            v.setTextViewText(GAUGE_VALUES[i], "${g.pct}%")
            if (!big) continue
            v.setTextViewText(GAUGE_LABELS[i], g.label)
            v.setTextViewText(GAUGE_DETAILS[i], g.detail)
        }
        // A flipper with one child would keep sliding the same chart in, so a lone chart stands still.
        val turning = card.slides.size > 1
        val stage = if (turning) R.id.chart_flipper else R.id.chart_single
        v.setViewVisibility(R.id.chart_flipper, if (turning) View.VISIBLE else View.GONE)
        v.setViewVisibility(R.id.chart_single, if (turning) View.GONE else View.VISIBLE)
        v.removeAllViews(stage)
        card.slides.forEachIndexed { i, s -> v.addView(stage, slide(context, s, i, card.slides.size, big)) }
        if (big) {
            v.setViewVisibility(R.id.gauge_row, if (card.gauges.isEmpty()) View.GONE else View.VISIBLE)
            // One line only: what needs Carlos first, else today's money.
            val footer = (if (card.note != null) card.footer else card.footer.reversed()).joinToString(" · ")
            v.setViewVisibility(R.id.card_footer, if (footer.isEmpty()) View.GONE else View.VISIBLE)
            v.setTextViewText(R.id.card_footer, footer)
        }
        return v
    }

    private fun slide(context: Context, s: Slide, index: Int, count: Int, big: Boolean): RemoteViews {
        val v = RemoteViews(context.packageName, if (big) R.layout.notification_chart_slide_big else R.layout.notification_chart_slide)
        // Collapsed there is half the width: the label takes the unit, so the errors still fit.
        val short = !big && s.kind == Kind.ACTIVITY
        v.setTextViewText(R.id.slide_label, if (short) "Events, 24 h" else s.label)
        v.setTextViewText(R.id.slide_value, if (short) s.value.substringBefore(' ') else s.value)
        v.setTextViewText(R.id.slide_note, s.note)
        val tone = when (s.tone) { Tone.GOOD -> R.color.notification_card_good; Tone.BAD -> R.color.notification_card_bad; Tone.PLAIN -> R.color.notification_card_muted }
        if (Build.VERSION.SDK_INT >= 31) v.setColor(R.id.slide_note, "setTextColor", tone)
        else v.setTextColor(R.id.slide_note, ContextCompat.getColor(context, tone))
        v.setContentDescription(R.id.slide, "${s.label}: ${s.value}, ${s.note}")
        v.setImageViewBitmap(R.id.slide_chart, if (big) draw(s, 356, 98, axis = true) else draw(s, 180, 40, axis = false))
        if (big && count > 1) v.setImageViewBitmap(R.id.slide_dots, dots(index, count))
        return v
    }

    /** Android strips a notification whose bitmaps pass a few MB, so the charts are drawn at a fixed scale, not the screen's. */
    private const val SCALE = 1.75f
    private const val AXIS = 0xFF84929D.toInt()
    private const val DOT = 0x80808080.toInt()
    private const val PINK = 0xFFFF4F9A.toInt()
    private const val GREEN = 0xFF34C759.toInt()

    /** The chart in a [w] x [h] dp box, with its axis labels in the bottom 14 dp when [axis]. */
    fun draw(s: Slide, w: Int, h: Int, axis: Boolean): Bitmap {
        val bmp = Bitmap.createBitmap((w * SCALE).roundToInt(), (h * SCALE).roundToInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp).apply { scale(SCALE, SCALE) }
        val bottom = if (axis) h - 14f else h.toFloat()
        if (s.line) line(c, s, w.toFloat(), bottom) else bars(c, s, w.toFloat(), bottom)
        if (axis) {
            val p = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = AXIS; textSize = 10.5f }
            val perBar = s.axis.size == s.values.size && !s.line
            s.axis.forEachIndexed { i, label ->
                val x = if (perBar) (i + 0.5f) * w / s.axis.size else i * w.toFloat() / (s.axis.size - 1).coerceAtLeast(1)
                p.textAlign = when { perBar -> Paint.Align.CENTER; i == 0 -> Paint.Align.LEFT; i == s.axis.lastIndex -> Paint.Align.RIGHT; else -> Paint.Align.CENTER }
                c.drawText(label, x, h - 3f, p)
            }
        }
        return bmp
    }

    private fun bars(c: Canvas, s: Slide, w: Float, bottom: Float) {
        val n = s.values.size
        val gap = if (n > 12) w / n * 0.2f else w / n * 0.17f
        val wide = (w - gap * (n - 1)) / n
        val top = s.values.indices.maxOf { s.values[it] + (s.errors.getOrNull(it) ?: 0.0) }.coerceAtLeast(1.0)
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        val room = bottom - 4f
        for (i in 0 until n) {
            val x = i * (wide + gap)
            val high = max(1.5f, (s.values[i] / top).toFloat() * room)
            p.color = s.color; p.alpha = if (i == n - 1) 255 else 140
            c.drawRoundRect(RectF(x, bottom - high, x + wide, bottom), 2f, 2f, p)
            val bad = ((s.errors.getOrNull(i) ?: 0.0) / top).toFloat() * room
            if (bad <= 0f) continue
            p.color = PINK
            c.drawRoundRect(RectF(x, bottom - high - bad, x + wide, bottom - high - 0.75f), 2f, 2f, p)
        }
    }

    private fun line(c: Canvas, s: Slide, w: Float, bottom: Float) {
        val lo = s.values.min() * 0.85
        val hi = s.values.max().let { if (it <= lo) lo + 1 else it }
        val pts = s.values.mapIndexed { i, v -> 4f + i * (w - 10f) / (s.values.size - 1) to bottom - 6f - ((v - lo) / (hi - lo)).toFloat() * (bottom - 14f) }
        val path = Path().apply { pts.forEachIndexed { i, (x, y) -> if (i == 0) moveTo(x, y) else lineTo(x, y) } }
        val area = Path(path).apply { lineTo(pts.last().first, bottom); lineTo(pts.first().first, bottom); close() }
        val rgb = s.color and 0x00FFFFFF
        c.drawPath(area, Paint(Paint.ANTI_ALIAS_FLAG).apply { shader = LinearGradient(0f, 0f, 0f, bottom, rgb or (0x60 shl 24), rgb, Shader.TileMode.CLAMP) })
        c.drawPath(path, Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = 2.5f; strokeJoin = Paint.Join.ROUND; strokeCap = Paint.Cap.ROUND; color = s.color })
        c.drawCircle(pts.last().first, pts.last().second, 4f, Paint(Paint.ANTI_ALIAS_FLAG).apply { color = s.color })
    }

    /** Which slide this is: a wide dot for the one on show. */
    private fun dots(index: Int, count: Int): Bitmap {
        val k = 3f
        val bmp = Bitmap.createBitmap(((14 + (count - 1) * 9) * k).roundToInt(), (5 * k).roundToInt(), Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp).apply { scale(k, k) }
        val p = Paint(Paint.ANTI_ALIAS_FLAG)
        var x = 0f
        for (i in 0 until count) {
            val wide = if (i == index) 14f else 5f
            p.color = if (i == index) Art.CYAN else DOT
            c.drawRoundRect(RectF(x, 0f, x + wide, 5f), 2.5f, 2.5f, p)
            x += wide + 4f
        }
        return bmp
    }
}
