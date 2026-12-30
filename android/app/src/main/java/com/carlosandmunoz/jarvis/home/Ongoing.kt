package com.carlosandmunoz.jarvis.home

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
import com.carlosandmunoz.jarvis.JarvisApp
import com.carlosandmunoz.jarvis.R
import com.carlosandmunoz.jarvis.data.Processes
import com.carlosandmunoz.jarvis.data.bool
import com.carlosandmunoz.jarvis.data.fmt
import com.carlosandmunoz.jarvis.data.num
import com.carlosandmunoz.jarvis.data.obj
import com.carlosandmunoz.jarvis.data.objs
import com.carlosandmunoz.jarvis.data.str
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToInt
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonObject

/** Persistent status notification (#1530): the status-bar icon is the readiness ring with its number, redrawn on every refresh. */
object Ongoing {
    const val CHANNEL = "status"
    const val FLAG = "ongoing"
    const val ACTION_AGAIN = "com.carlosandmunoz.jarvis.ONGOING_AGAIN"
    private const val PARTS = "ongoing.parts"
    private const val ID = 1530

    data class Content(
        val readiness: Int?, val title: String, val text: String, val lines: List<String>, val urgent: Boolean, val at: Long, val chip: String?,
        val waiting: Boolean = false, val ring: Boolean = true, val bar: Boolean = true, val live: Boolean = true,
        val counts: String = "", val card: StatusCard.Card? = null,
    )

    /**
     * Chrome the notification shows, picked in Settings. Rings and bars are [StatusSlot]s (#3610);
     * the old `readiness` / `bar` keys still parse for migration via [StatusSlot.fromParts].
     */
    enum class Part(val key: String, val label: String, val hint: String) {
        READINESS("readiness", "Readiness in the title", "Readiness percent next to the app name; the status-bar icon follows the readiness ring in the card"),
        ALERTS("alerts", "Alerts and warnings", "How many, next to the app name"),
        APPROVALS("approvals", "Approvals waiting", "Notices waiting for Send or Drop"),
        PROCESSES("processes", "Processes", "What runs now and what needs you, as \"2 running · 1 needs you\""),
        TOP("top", "Top briefing line", "The most urgent line from the briefing"),
        MONEY("money", "Today's money", "Revenue and sales today"),
        CHIP("live", "Live Update instead of the card", "Android 16: a chip by the clock, pinned at the top of the shade. Android can't pin the card, so this swaps it for text and one readiness bar");

        companion object {
            val ALL = entries.toSet()
            val DEFAULT = ALL - CHIP
            /** Settings rows; rings and bars are edited as slots, not here. */
            val SETTINGS = entries.toList()
            fun of(saved: String?): Set<Part> = saved?.split(",")?.let { k -> entries.filter { it.key in k }.toSet() } ?: DEFAULT
        }
    }

    fun enabled(app: JarvisApp) = app.vault.flag(FLAG, true)

    fun parts(app: JarvisApp) = Part.of(app.vault.get(PARTS))

    fun setParts(app: JarvisApp, parts: Set<Part>) = app.vault.put(PARTS, parts.joinToString(",") { it.key })

    fun slots(app: JarvisApp) = StatusSlot.fromParts(app.vault.get(StatusSlot.KEY), app.vault.get(PARTS))

    fun setSlots(app: JarvisApp, slots: List<StatusSlot>) = app.vault.put(StatusSlot.KEY, StatusSlot.encode(slots))

    fun charts(app: JarvisApp) = StatusCharts.Kind.of(app.vault.get(StatusCharts.KEY))

    fun setCharts(app: JarvisApp, charts: Set<StatusCharts.Kind>) = app.vault.put(StatusCharts.KEY, StatusCharts.Kind.encode(charts))

    fun channel(context: Context) {
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL, "Live status", NotificationManager.IMPORTANCE_LOW).apply {
                description = "Stays in the status bar and comes back if swiped away: readiness as a ring, what needs you, and today's money. Updates silently; turn it off in Jarvis settings."
                setShowBadge(false)
            })
    }

    fun content(
        snap: JsonObject,
        today: JsonObject?,
        at: Long,
        approvals: Int?,
        show: Set<Part> = Part.DEFAULT,
        slots: List<StatusSlot> = StatusSlot.DEFAULT,
        charts: Set<StatusCharts.Kind> = StatusCharts.Kind.of(null),
        day: LocalDate = LocalDate.now(ZoneId.of("America/Bogota")),
    ): Content {
        val w = Watch.summary(snap, today, at)
        val ready = w.readiness?.roundToInt()
        val alerts = Part.ALERTS in show
        val waiting = Part.APPROVALS in show && (approvals ?: 0) > 0
        val counts = listOfNotNull(
            w.alerts.takeIf { alerts && it > 0 }?.let { Home.plural(it, "alert") },
            w.warns.takeIf { alerts && it > 0 }?.let { Home.plural(it, "warning") },
            approvals?.takeIf { waiting }?.let { Home.plural(it, "approval") + " waiting" },
        ).joinToString(" · ").ifEmpty { if (alerts) w.headline else "" }
        val money = "Today ${w.revenue} · " + Home.plural(w.sales, "sale")
        val title = listOfNotNull(
            (if (ready == null) "Readiness —" else "Readiness $ready%").takeIf { Part.READINESS in show },
            counts.ifEmpty { null },
        ).joinToString(" · ").ifEmpty { "Jarvis" }
        val lines = listOfNotNull(Processes.summary(snap.obj("processes"))?.takeIf { Part.PROCESSES in show }, w.top?.takeIf { Part.TOP in show }, money.takeIf { Part.MONEY in show })
        val hasReadinessSlot = slots.any { it.metric == StatusSlot.Metric.READINESS.key }
        val chip = when {
            Part.CHIP !in show -> null
            alerts && w.alerts > 0 -> Home.plural(w.alerts, "alert")
            waiting -> "$approvals waiting"
            (Part.READINESS in show || hasReadinessSlot) && ready != null -> "$ready%"
            else -> null
        }
        val urgent = alerts && w.alerts > 0
        val color = when { urgent -> PINK; waiting -> AMBER; else -> CYAN }
        val (rings, bars) = cardMetrics(snap, slots, ready, color)
        val processes = snap.obj("processes")
        val note = Processes.summary(processes)?.takeIf { Part.PROCESSES in show && Processes.needsYou(processes) > 0 }
        val state = when { w.alerts > 0 -> Home.plural(w.alerts, "alert"); w.warns > 0 -> Home.plural(w.warns, "warning"); else -> "All clear" }
        val card = StatusCard.Card(rings, bars, lines, note, gauges(snap, slots, ready, color, state), StatusCharts.slides(snap, charts, day, ZoneId.systemDefault()))
        return Content(ready, title, lines.firstOrNull().orEmpty(), lines, urgent, at, chip,
            waiting = waiting, ring = hasReadinessSlot || Part.READINESS in show, bar = bars.isNotEmpty(),
            live = Part.CHIP in show, counts = counts, card = card)
    }

    /** The rings above the charts (#5473): the first three slots with data, rings before bars, each with its value in words. */
    fun gauges(snap: JsonObject, slots: List<StatusSlot>, ready: Int?, readinessColor: Int, state: String): List<StatusCharts.Gauge> =
        slots.sortedBy { it.kind != StatusSlot.Kind.RING }.mapNotNull { slot ->
            val ring = ringFor(slot, snap, ready, readinessColor) ?: return@mapNotNull null
            val detail = when (slot.metric) {
                StatusSlot.Metric.READINESS.key -> state
                StatusSlot.Metric.UPTIME.key -> if (ring.pct == 100) "All up" else "Pages down"
                else -> barsFor(slot, snap).firstOrNull()?.value.orEmpty().removeSuffix(" online")
            }
            val label = if (slot.metric == StatusSlot.Metric.CONNECTIONS.key && slot.label.isNullOrBlank()) "Online" else ring.label
            StatusCharts.Gauge(ring.pct, label, detail, ring.color)
        }.take(3)

    /** Builds rings then bars from the ordered slots, capped at the card's two rings and three bars. */
    fun cardMetrics(
        snap: JsonObject,
        slots: List<StatusSlot>,
        ready: Int?,
        readinessColor: Int,
    ): Pair<List<StatusCard.Ring>, List<StatusCard.Bar>> {
        val rings = mutableListOf<StatusCard.Ring>()
        val bars = mutableListOf<StatusCard.Bar>()
        for (slot in slots) {
            when (slot.kind) {
                StatusSlot.Kind.RING -> if (rings.size < 2) ringFor(slot, snap, ready, readinessColor)?.let { rings += it }
                StatusSlot.Kind.BAR -> {
                    val room = 3 - bars.size
                    if (room > 0) bars += barsFor(slot, snap).take(room)
                }
            }
        }
        return rings to bars
    }

    fun ringFor(slot: StatusSlot, snap: JsonObject, ready: Int?, readinessColor: Int): StatusCard.Ring? {
        val name = slot.label?.takeIf { it.isNotBlank() }
        return when (slot.metric) {
            StatusSlot.Metric.READINESS.key -> ready?.let { StatusCard.Ring(it, name ?: "Readiness", readinessColor) }
            StatusSlot.Metric.UPTIME.key -> uptime(snap, name)
            StatusSlot.Metric.CONNECTIONS.key -> connections(snap)?.let { (pct, value, color) ->
                StatusCard.Ring(pct, name ?: "Connections", color)
            }
            StatusSlot.Metric.TARGETS.key -> targets(snap).firstOrNull()?.let { b ->
                StatusCard.Ring(b.pct, name ?: b.label, b.color)
            }
            StatusSlot.Metric.GOALS.key -> goals(snap).firstOrNull()?.let { b ->
                StatusCard.Ring(b.pct, name ?: b.label, b.color)
            }
            else -> null
        }
    }

    fun barsFor(slot: StatusSlot, snap: JsonObject): List<StatusCard.Bar> {
        val name = slot.label?.takeIf { it.isNotBlank() }
        return when (slot.metric) {
            StatusSlot.Metric.READINESS.key -> {
                val w = Watch.summary(snap, null, 0L)
                val ready = w.readiness?.roundToInt() ?: return emptyList()
                listOf(StatusCard.Bar(name ?: "Readiness", "$ready%", ready, CYAN))
            }
            StatusSlot.Metric.UPTIME.key -> {
                val r = uptime(snap) ?: return emptyList()
                listOf(StatusCard.Bar(name ?: r.label, "${r.pct}%", r.pct, r.color))
            }
            StatusSlot.Metric.CONNECTIONS.key -> connections(snap)?.let { (pct, value, color) ->
                listOf(StatusCard.Bar(name ?: "Connections", value, pct, color))
            }.orEmpty()
            StatusSlot.Metric.TARGETS.key -> targets(snap).let { list ->
                if (name == null) list else list.mapIndexed { i, b -> if (i == 0) b.copy(label = name) else b }
            }
            StatusSlot.Metric.GOALS.key -> goals(snap).let { list ->
                if (name == null) list else list.mapIndexed { i, b -> if (i == 0) b.copy(label = name) else b }
            }
            else -> emptyList()
        }
    }

    /** Pages answering right now. */
    fun uptime(snap: JsonObject, label: String? = null): StatusCard.Ring? {
        val pages = snap.obj("external").obj("uptime").objs("pages").takeIf { it.isNotEmpty() } ?: return null
        val up = pages.count { it.bool("ok") == true }
        return StatusCard.Ring(up * 100 / pages.size, label ?: "Uptime", if (up == pages.size) GREEN else if (up * 2 >= pages.size) AMBER else PINK)
    }

    fun connections(snap: JsonObject): Triple<Int, String, Int>? {
        val states = snap.objs("connections").map { it.str("state") }
        if (states.isEmpty()) return null
        val on = states.count { it != "down" && it != "partial" }
        return Triple(on * 100 / states.size, "$on of ${states.size} online", if (on < states.size) AMBER else CYAN)
    }

    fun goals(snap: JsonObject): List<StatusCard.Bar> = Home.goals(snap).take(2).map { g ->
        val color = when (g.status) { "done" -> GREEN; "behind" -> AMBER; "far-behind" -> PINK; else -> CYAN }
        StatusCard.Bar(g.label, "${fmt(g.value, 0)} of ${fmt(g.target, 0)}", (g.pct * 100).roundToInt(), color)
    }

    fun targets(snap: JsonObject): List<StatusCard.Bar> {
        val rank = listOf("missed", "behind", "on-pace", "waiting", "done")
        return snap.obj("external").obj("targets").objs("targets")
            .sortedBy { rank.indexOf(it.str("status")).let { i -> if (i < 0) rank.size else i } }
            .take(2)
            .map { t ->
                val target = maxOf(1.0, t.num("target") ?: 1.0)
                val actual = t.num("actual") ?: 0.0
                val color = when (t.str("status")) { "done" -> GREEN; "behind" -> AMBER; "missed" -> PINK; else -> CYAN }
                StatusCard.Bar(t.str("label").orEmpty(), "${fmt(actual, 0)} of ${fmt(target, 0)}", (actual * 100 / target).roundToInt(), color)
            }
    }

    /** Legacy helper: connections, then targets, then goals — used by tests that still call [bars]. */
    fun bars(snap: JsonObject): List<StatusCard.Bar> =
        listOfNotNull(connections(snap)?.let { (pct, value, color) -> StatusCard.Bar("Connections", value, pct, color) }) +
            targets(snap) + goals(snap)

    private const val CYAN = 0xFF38E1FF.toInt()
    private const val PINK = 0xFFFF4F9A.toInt()
    private const val AMBER = 0xFFFFB020.toInt()
    private const val GREEN = 0xFF34C759.toInt()

    /** Shows, updates or removes the notification to match the saved snapshot and the Settings switch. */
    suspend fun show(context: Context, today: suspend () -> JsonObject?) {
        val app = context.applicationContext as JarvisApp
        val nm = NotificationManagerCompat.from(app)
        val saved = Home.snapshot(app)
        val allowed = Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(app, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (saved == null || !enabled(app) || !allowed) { nm.cancel(ID); return }
        val (snap, at) = saved
        val c = content(snap, today(), at, approvals(app, snap), parts(app), slots(app), charts(app))
        val open = PendingIntent.getActivity(app, ID, Home.open(app, "overview"), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val again = PendingIntent.getBroadcast(app, ID, Intent(app, OngoingReceiver::class.java).setAction(ACTION_AGAIN), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        val icon = if (c.ring) IconCompat.createWithBitmap(ring(c.readiness, (24 * app.resources.displayMetrics.density).roundToInt()))
            else IconCompat.createWithResource(app, R.drawable.ic_stat_jarvis)
        fun base() = NotificationCompat.Builder(app, CHANNEL)
            .setSmallIcon(icon)
            .setColor(when { c.urgent -> PINK; c.waiting -> AMBER; else -> CYAN })
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(true)
            .setWhen(c.at)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setContentIntent(open)
            .setDeleteIntent(again)
        val public = base().setContentTitle(if (c.readiness == null || !c.ring) "Jarvis" else "Readiness ${c.readiness}%").build()
        val live = c.live && Build.VERSION.SDK_INT >= 36
        val n = base()
            .setContentTitle(c.title)
            .apply {
                if (live || c.card == null) {
                    if (c.bar && c.readiness != null) setProgress(100, c.readiness.coerceIn(0, 100), false)
                    if (c.lines.isNotEmpty()) setContentText(c.text).setStyle(NotificationCompat.BigTextStyle().bigText(c.lines.joinToString("\n")))
                } else {
                    setContentText(c.text)
                    setSubText(c.counts.ifEmpty { null })
                    setStyle(NotificationCompat.DecoratedCustomViewStyle())
                    // Without chart data the card keeps its bars; collapsed, what needs Carlos comes before a chart.
                    val charts = c.card.slides.isNotEmpty()
                    setCustomContentView(if (charts && c.card.note == null) StatusCharts.views(app, c.card, big = false) else StatusCard.views(app, c.card, big = false))
                    setCustomBigContentView(if (charts) StatusCharts.views(app, c.card, big = true) else StatusCard.views(app, c.card, big = true))
                }
            }
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(public)
            .build()
        runCatching { nm.notify(ID, if (live) promote(app, n, c.chip) else n) }
    }

    /**
     * Android 16+ Live Update: the status-bar chip, the top of the shade and the lock screen. Inbox style can't be promoted, hence big text.
     * The app compiles against API 35, so the API 36 builder calls go through reflection.
     */
    private fun promote(context: Context, n: Notification, chip: String?): Notification {
        if (Build.VERSION.SDK_INT < 36) return n
        return runCatching {
            val b = Notification.Builder.recoverBuilder(context, n)
            Notification.Builder::class.java.getMethod("setRequestPromotedOngoing", Boolean::class.javaPrimitiveType).invoke(b, true)
            Notification.Builder::class.java.getMethod("setShortCriticalText", String::class.java).invoke(b, chip)
            b.build()
        }.getOrDefault(n)
    }

    /** Owner notices waiting for Send or Drop; the last count when offline. */
    private suspend fun approvals(app: JarvisApp, snap: JsonObject): Int? {
        (snap["notices"] as? JsonObject)?.let { return it.objs("notices").size }
        if (!app.auth.signedIn) return null
        val fresh = runCatching { app.api.call("notices", 1).objs("notices").size }.getOrNull()
        if (fresh != null) app.vault.put("ongoing.approvals", fresh.toString())
        return fresh ?: app.vault.get("ongoing.approvals")?.toIntOrNull()
    }

    /** White on transparent, since the status bar tints small icons by alpha: a faint track, the filled arc, the number inside. */
    fun ring(readiness: Int?, size: Int): Bitmap {
        val bmp = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val g = Canvas(bmp)
        val stroke = size * 0.11f
        val box = RectF(stroke / 2, stroke / 2, size - stroke / 2, size - stroke / 2)
        val line = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE; strokeWidth = stroke; color = 0xFFFFFFFF.toInt(); strokeCap = Paint.Cap.ROUND }
        g.drawArc(box, 0f, 360f, false, Paint(line).apply { alpha = 90; strokeCap = Paint.Cap.BUTT })
        if (readiness != null && readiness > 0) g.drawArc(box, -90f, 360f * readiness.coerceIn(0, 100) / 100f, false, line)
        val label = when { readiness == null -> "–"; readiness >= 100 -> "✓"; else -> readiness.toString() }
        val text = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = 0xFFFFFFFF.toInt(); typeface = Typeface.create(Typeface.DEFAULT, Typeface.BOLD); textAlign = Paint.Align.CENTER
            textSize = size * if (label.length > 2) 0.4f else if (label.length > 1) 0.52f else 0.58f
        }
        g.drawText(label, size / 2f, size / 2f - (text.descent() + text.ascent()) / 2, text)
        return bmp
    }
}

/**
 * Android 14+ lets a swipe remove even an ongoing notification, so a dismissal puts it straight back; the Settings switch is the
 * way to turn it off. Boot and app updates clear notifications too, so it is redrawn from the saved snapshot then as well.
 */
class OngoingReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext as JarvisApp
        val pending = goAsync()
        CoroutineScope(Dispatchers.Default).launch {
            try {
                runCatching { Ongoing.show(app, Home.today(app)) }
                if (intent.action != Ongoing.ACTION_AGAIN) Home.refreshSoon(app)
            } finally {
                pending.finish()
            }
        }
    }
}
