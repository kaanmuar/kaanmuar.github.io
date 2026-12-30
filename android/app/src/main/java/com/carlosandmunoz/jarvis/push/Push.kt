package com.carlosandmunoz.jarvis.push

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import com.carlosandmunoz.jarvis.home.Home
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.carlosandmunoz.jarvis.JarvisApp
import com.carlosandmunoz.jarvis.MainActivity
import com.carlosandmunoz.jarvis.R
import com.google.firebase.messaging.FirebaseMessaging
import kotlin.coroutines.resume
import kotlin.coroutines.suspendCoroutine
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import com.carlosandmunoz.jarvis.data.CardImages
import com.carlosandmunoz.jarvis.data.JSON
import com.carlosandmunoz.jarvis.data.obj
import com.carlosandmunoz.jarvis.data.str
import com.carlosandmunoz.jarvis.data.Processes
import com.carlosandmunoz.jarvis.home.Ongoing
import com.carlosandmunoz.jarvis.home.Watch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull

/** Push alerts (#1416): channels, the FCM token handed to the jarvis function, and the notifications it sends. */
object Push {
    const val ALERTS = "alerts"
    const val BRIEFING = "briefing"
    const val MONEY = "money"
    const val REVIEWS = "reviews"
    const val OUTREACH = "outreach"
    const val INBOX = "inbox"
    const val DESK = "desk"
    const val SOCIAL = "social"
    const val CODES = "codes"
    const val ENGAGEMENT = "engagement"
    const val HOURLY = "hourly"
    const val EXTRA_TAB = "jarvis.tab"
    private val CHANNELS = mapOf(
        ALERTS to Triple("Alerts", "Threshold crossings from the hourly watch: a page down, TLS, failed jobs and runs.", NotificationManager.IMPORTANCE_HIGH),
        BRIEFING to Triple("Daily briefing", "The 07:40 briefing: the last 24 hours, goals and alerts.", NotificationManager.IMPORTANCE_DEFAULT),
        MONEY to Triple("Payments", "Each live PayPal payment: what was bought, the amount and who paid.", NotificationManager.IMPORTANCE_HIGH),
        REVIEWS to Triple("New reviews", "A customer's URL review finished: the site, its score and the plan.", NotificationManager.IMPORTANCE_DEFAULT),
        OUTREACH to Triple("Outreach approvals", "Owner notices waiting for you to send or drop, at most once an hour.", NotificationManager.IMPORTANCE_DEFAULT),
        INBOX to Triple("Inbox", "CV messages, CV feedback and site owners' replies to outreach.", NotificationManager.IMPORTANCE_HIGH),
        DESK to Triple("Review desk", "URL review runs as they go, held re-runs, comparisons, and runs that need you.", NotificationManager.IMPORTANCE_DEFAULT),
        SOCIAL to Triple("Social posts", "Posts Jarvis proposes for the social hub, to post or skip.", NotificationManager.IMPORTANCE_DEFAULT),
        ENGAGEMENT to Triple("Social engagement", "Reply drafts to approve, edit or dismiss, and the daily, weekly and monthly engagement reports.", NotificationManager.IMPORTANCE_DEFAULT),
        HOURLY to Triple("Hourly recap", "The last hour's most relevant events in one notification; silent at night.", NotificationManager.IMPORTANCE_DEFAULT),
        CODES to Triple("Sign-in codes", "Codes and confirm links mailed to qa@ and the channel addresses, with a Copy button.", NotificationManager.IMPORTANCE_HIGH),
        "review" to Triple("Reviews", "URL reviews you started by sharing a link to Jarvis.", NotificationManager.IMPORTANCE_DEFAULT),
        "test" to Triple("Tests", "Test notifications sent from Settings.", NotificationManager.IMPORTANCE_LOW)
    )

    fun channels(context: Context) {
        val nm = context.getSystemService(NotificationManager::class.java)
        CHANNELS.forEach { (id, c) -> nm.createNotificationChannel(NotificationChannel(id, c.first, c.third).apply { description = c.second }) }
    }

    fun kinds(app: JarvisApp) = listOf(ALERTS, BRIEFING, MONEY, REVIEWS, OUTREACH, INBOX, DESK, SOCIAL, CODES, ENGAGEMENT, HOURLY).associateWith { app.vault.flag("push.$it", true) }

    suspend fun token(): String? = suspendCoroutine { done ->
        FirebaseMessaging.getInstance().token.addOnCompleteListener { done.resume(if (it.isSuccessful) it.result else null) }
    }

    /** Tells the jarvis function where to push and which kinds this phone wants. */
    suspend fun sync(app: JarvisApp, token: String? = null): Boolean {
        if (!app.auth.signedIn) return false
        val t = token ?: token() ?: return false
        val kinds = JsonObject(kinds(app).mapValues { JsonPrimitive(it.value) })
        app.api.call("register-device", 1, mapOf("token" to JsonPrimitive(t), "name" to JsonPrimitive(Build.MANUFACTURER.replaceFirstChar { it.uppercase() } + " " + Build.MODEL), "kinds" to kinds))
        return true
    }

    suspend fun forget(app: JarvisApp) {
        val t = token() ?: return
        runCatching { app.api.call("unregister-device", 1, mapOf("token" to JsonPrimitive(t))) }
        runCatching { FirebaseMessaging.getInstance().deleteToken() }
    }

    /** A button a push asks for (#1670); input makes it an inline reply, and act "open" opens its tab or url on the phone (#1977). */
    data class Button(val act: String, val label: String, val input: String?, val tab: String? = null, val url: String? = null)

    fun buttons(data: Map<String, String>): List<Button> = runCatching {
        (JSON.parseToJsonElement(data["actions"] ?: "[]") as JsonArray).filterIsInstance<JsonObject>().mapNotNull { o ->
            val act = o.str("act") ?: return@mapNotNull null
            Button(act, o.str("label") ?: act, o.str("input"), o.str("tab"), o.str("url"))
        }.take(3)
    }.getOrDefault(emptyList())

    private fun openIntent(context: Context, link: String?, tab: String?): Intent =
        if (link != null) Intent(Intent.ACTION_VIEW, Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        else Intent(context, MainActivity::class.java).putExtra(EXTRA_TAB, tab ?: "overview").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)

    private fun openAction(context: Context, data: Map<String, String>, button: Button): NotificationCompat.Action {
        val intent = openIntent(context, button.url?.takeIf { it.startsWith("https://") }, button.tab)
        val pi = PendingIntent.getActivity(context, (tagOf(data) + "open" + button.tab.orEmpty() + button.url.orEmpty()).hashCode(), intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        return NotificationCompat.Action.Builder(0, button.label, pi).build()
    }

    /** A section push (#2509), data only: fetches just the sections the saved snapshots do not hold yet (#2510),
        then redraws the widgets, the ongoing notification, the watch and the open app. */
    fun sections(context: Context, data: Map<String, String>) {
        val app = context.applicationContext as JarvisApp
        if (!app.auth.signedIn) return
        val named = data["sections"].orEmpty().split(",")
        val patched = "processes" in named && runBlocking { withTimeoutOrNull(8_000) { processes(app) } } == true
        val rest = if (patched) data + ("sections" to named.filter { it != "processes" }.joinToString(",")) else data
        if (Home.pushStale(app, rest)) Home.refreshSections(context, rest)
        else cancelPeerNotices(app, named)
    }

    /** After peers act (#3570): drop engagement replies no longer waiting, and the briefing tray item when briefing moved. */
    fun cancelPeerNotices(app: JarvisApp, sections: List<String>) {
        val nm = app.getSystemService(NotificationManager::class.java) ?: return
        if ("marketing" in sections) {
            val waiting = engageWaitingKeys(app)
            nm.activeNotifications.filter { it.tag?.startsWith("jarvis-engage-") == true }
                .filter { n -> n.tag!!.removePrefix("jarvis-engage-") !in waiting }
                .forEach { nm.cancel(it.tag, it.id) }
        }
        if ("briefing" in sections) nm.cancel("jarvis-briefing", 1)
    }

    fun cancelStaleEngage(app: JarvisApp) = cancelPeerNotices(app, listOf("marketing"))

    private fun engageWaitingKeys(app: JarvisApp): Set<String> {
        val snap = app.api.saved("snapshot", 1)?.json ?: return emptySet()
        val waiting = snap.obj("external")?.obj("engagement")?.let { e ->
            (e["waiting"] as? JsonArray)?.mapNotNull { (it as? JsonObject)?.str("key") }
        }.orEmpty()
        return waiting.toSet()
    }

    /** A processes push (#2548): one read for the section, put into every kept snapshot and the screen on show, then the
        status notification and the watch; the rest of the snapshot is left for its own push. */
    suspend fun processes(app: JarvisApp): Boolean {
        val out = runCatching { app.api.call("processes", 1) }.getOrNull() ?: return false
        val p = out.obj("processes") ?: return false
        listOf(1, 7, 30, 90, 365).forEach { d -> app.api.patchSaved("snapshot", d) { Processes.patch(it, p, out.obj("version")) } }
        Processes.pushed.tryEmit(out)
        val kept: suspend () -> JsonObject? = { app.api.saved("snapshot", 1)?.json }
        runCatching { Ongoing.show(app, kept) }
        runCatching { Watch.sync(app, kept) }
        return true
    }


    private fun allowed(context: Context) =
        Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED

    private fun kindOf(data: Map<String, String>) = data["kind"]?.takeIf { it in CHANNELS } ?: ALERTS

    private fun tagOf(data: Map<String, String>) = data["tag"] ?: kindOf(data)

    fun show(context: Context, data: Map<String, String>) {
        if (data["kind"] in setOf(ALERTS, BRIEFING, MONEY, REVIEWS)) Home.refreshSoon(context)
        if (!allowed(context)) return
        val body = data["body"] ?: ""
        val lines = runCatching { (JSON.parseToJsonElement(data["lines"] ?: "[]") as JsonArray).map { (it as JsonPrimitive).content } }.getOrDefault(emptyList())
        val n = builder(context, data, body, lines, CardImages.load(data["image"])).setSilent(data["quiet"] == "1")
        if (!data["ref"].isNullOrEmpty()) buttons(data).forEach { n.addAction(if (it.act == "open") openAction(context, data, it) else NotifyActions.action(context, data, it)) }
        data["code"]?.takeIf { kindOf(data) == CODES && it.isNotBlank() }?.let { n.addAction(CodeCopy.action(context, it, tagOf(data))).setTimeoutAfter(15 * 60 * 1000L) }
        NotificationManagerCompat.from(context).notify(tagOf(data), 1, n.build())
    }

    /** The same notification after a button: busy while it runs, then the outcome, with Retry when it failed. */
    fun result(context: Context, data: Map<String, String>, shown: String, retry: Button? = null, retryText: String? = null, busy: Boolean = false) {
        if (!allowed(context)) return
        val n = builder(context, data, shown, emptyList(), CardImages.cached(data["image"])).setSilent(true).setOnlyAlertOnce(true)
        if (busy) n.setProgress(0, 0, true).setOngoing(true).setAutoCancel(false)
        else if (retry == null) n.setTimeoutAfter(10 * 60 * 1000L)
        retry?.let { n.addAction(NotifyActions.action(context, data, it, retryText)) }
        NotificationManagerCompat.from(context).notify(tagOf(data), 1, n.build())
    }

    /** picture is the push's card image (#2248): expanded it shows big, collapsed as the thumbnail; without one the text styles stand. */
    private fun builder(context: Context, data: Map<String, String>, body: String, lines: List<String>, picture: Bitmap? = null): NotificationCompat.Builder {
        val kind = kindOf(data)
        val tag = tagOf(data)
        val open = openIntent(context, data["url"]?.takeIf { it.startsWith("https://") }, data["tab"])
        val style = when {
            picture != null -> NotificationCompat.BigPictureStyle().bigPicture(CardImages.forPush(picture)).bigLargeIcon(null as Bitmap?).setSummaryText(body)
            lines.size > 1 -> NotificationCompat.InboxStyle().also { s -> lines.forEach(s::addLine); if (kind != HOURLY) s.setSummaryText(body.take(60)) }
            else -> NotificationCompat.BigTextStyle().bigText(body)
        }
        return NotificationCompat.Builder(context, kind)
            .setSmallIcon(R.drawable.ic_stat_jarvis)
            .setColor(0xFF38E1FF.toInt())
            .setContentTitle(data["title"] ?: "Jarvis")
            .setContentText(body)
            .setLargeIcon(picture)
            .setStyle(style)
            .setAutoCancel(true)
            .setCategory(if (kind == ALERTS) NotificationCompat.CATEGORY_ERROR else NotificationCompat.CATEGORY_STATUS)
            .setContentIntent(PendingIntent.getActivity(context, tag.hashCode(), open, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
    }
}
