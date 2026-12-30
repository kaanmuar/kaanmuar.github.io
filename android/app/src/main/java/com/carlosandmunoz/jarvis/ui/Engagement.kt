package com.carlosandmunoz.jarvis.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.carlosandmunoz.jarvis.JarvisViewModel
import com.carlosandmunoz.jarvis.UiState
import com.carlosandmunoz.jarvis.data.ago
import com.carlosandmunoz.jarvis.data.bool
import com.carlosandmunoz.jarvis.data.fmt
import com.carlosandmunoz.jarvis.data.isOk
import com.carlosandmunoz.jarvis.data.num
import com.carlosandmunoz.jarvis.data.obj
import com.carlosandmunoz.jarvis.data.objs
import com.carlosandmunoz.jarvis.data.pairs
import com.carlosandmunoz.jarvis.data.str
import com.carlosandmunoz.jarvis.data.strings
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** Jarvis > Engagement (#1988): the scout's posts in our field, its plan, and the replies waiting for Carlos. */
object Engagement {
    /** One send of the daily report (#5470, functions/auto-send.js). */
    fun sendTitle(m: JsonObject): String =
        listOfNotNull(m.str("what"), m.str("who"), m.str("network")).filter { it.isNotEmpty() }.joinToString(" · ")

    fun sendBody(m: JsonObject, at: String): String = listOfNotNull(
        listOfNotNull(at, m.str("how"), m.str("by")).filter { it.isNotEmpty() }.joinToString(", "),
        m.str("where")?.ifEmpty { null },
        m.str("text")?.ifEmpty { null },
        m.str("error")?.ifEmpty { null }?.let { "Failed: $it" },
    ).joinToString("\n")

    fun sendUrl(m: JsonObject): String? = listOf(m.str("url"), m.str("where")).firstOrNull { it?.startsWith("https://") == true }

    val LIMIT = mapOf("bluesky" to 300, "mastodon" to 500, "youtube" to 500, "x" to 280, "x_es" to 280, "linkedin" to 1200, "facebook" to 1000, "instagram" to 1000, "threads" to 500, "tiktok" to 150, "telegram" to 1000, "reddit" to 1500)
    val ACTIONS = listOf("like", "repost", "follow", "reply")
    /** The daily caps in Settings: the four actions, and joins on Telegram and Reddit (#2614). */
    val CAPS = ACTIONS + "join"

    fun limit(network: String?) = LIMIT[network] ?: 300

    /** The decision a tap sends: an Approve with changed text goes as an edit. */
    fun decision(draft: String, typed: String, approve: Boolean) = when {
        !approve -> "dismiss"
        typed.trim() != draft.trim() -> "edit"
        else -> "approve"
    }

    /** Gemini's English translation of a draft in another language (#2630); after an edit it describes the original. */
    fun english(reply: JsonObject?, typed: String): String? {
        val en = reply.str("english")?.trim()?.ifEmpty { null } ?: return null
        return if (typed.trim() == reply.str("draft").orEmpty().trim()) "In English: $en" else "In English (the original draft): $en"
    }

    /** "like: planned · reply: waiting", or why the post was left alone. */
    fun plan(post: JsonObject): String {
        val acts = post.obj("actions")?.entries?.mapNotNull { (k, v) -> (v as? JsonObject)?.str("status")?.let { "$k: $it" } } ?: emptyList()
        val skip = post.str("skip")?.takeIf { it.isNotEmpty() }?.let { "left alone: $it" }
        return (acts + listOfNotNull(skip, if (post.str("verdict") == "trend") "trend only" else null)).joinToString(" · ").ifEmpty { "watch" }
    }

    /** Today's use against the cap per action on one network, as "like 3/60 · reply 1/15". */
    fun usage(g: JsonObject?, network: String): String =
        ACTIONS.joinToString(" · ") { a -> "$a ${fmt(g.obj("used").obj(network).num(a) ?: 0.0)}/${fmt(g.obj("caps").num(a))}" } +
            (g.obj("joins").obj("caps").num(network)?.let { " · join ${fmt(g.obj("used").obj(network).num("join") ?: 0.0)}/${fmt(it)}" } ?: "")

    /** One join from the log (#2614): "would join (dry run) · subreddit · en · 90,000 members · Testing". */
    fun joinLine(j: JsonObject): String = listOfNotNull(
        when (j.str("status")) { "dry" -> "would join (dry run)"; "member" -> "already in it"; else -> j.str("status") },
        j.str("kind")?.ifEmpty { null }, j.str("lang")?.ifEmpty { null }, "${fmt(j.num("members") ?: 0.0)} members",
        j.str("topic")?.ifEmpty { null },
        j.str("botAdd")?.takeIf { it.isNotEmpty() }?.let { "bot: $it" },
        j.str("error")?.ifEmpty { null }
    ).joinToString(" · ")

    fun metrics(post: JsonObject): String {
        val m = post.obj("metrics")
        return listOfNotNull("♥ ${fmt(m.num("likes") ?: 0.0)}", "↩ ${fmt(m.num("replies") ?: 0.0)}", "⟳ ${fmt(m.num("reposts") ?: 0.0)}",
            m.num("views")?.takeIf { it > 0 }?.let { "▶ ${fmt(it)}" }, "score ${fmt(post.num("score"))}").joinToString(" · ")
    }

    fun author(post: JsonObject): String = post.obj("author").let { it.str("name")?.ifEmpty { null } ?: it.str("handle").orEmpty() }

    /** The card title: the post's title or text, without the links Mastodon and Bluesky posts end on. */
    fun headline(post: JsonObject, max: Int = 160): String =
        (post.str("title")?.ifEmpty { null } ?: post.str("text").orEmpty()).replace(Regex("https?://\\S+"), "").replace(Regex("\\s+"), " ").trim().take(max)

    /** Likes, reposts and follows the poster carried out (#1990): done when live, dry in a dry run. */
    fun carried(t: JsonObject?, kind: String): Double = listOf("like", "repost", "follow").sumOf { t.num("${it}_$kind") ?: 0.0 }

    /** One account row: "connected as qalaburlreview · bot flag on", "not connected", plus the last error. */
    fun account(a: JsonObject): String = listOfNotNull(
        if (a.bool("connected") == true) "connected as ${a.str("account").orEmpty()}" else "not connected",
        if (a.bool("bot") == true) "bot flag on" else null,
        a.str("error")?.ifEmpty { null }?.let { "last error: $it" }
    ).joinToString(" · ")

    val APP_PASSWORD = Regex("^[a-z0-9]{4}(-[a-z0-9]{4}){3}$", RegexOption.IGNORE_CASE)
    /** A Telegram bot token from BotFather (#2614). */
    val BOT_TOKEN = Regex("^\\d{5,}:[A-Za-z0-9_-]{30,}$")
    const val SHOWN = 5

    /** Report replies (#2465, #2471): invites under posts that name a site we reviewed. */
    fun isReport(post: JsonObject?): Boolean = post.str("campaign") == "report-reply"

    /** Trending-tag drafts from scout-drafts.json (#3814): Save never posts. */
    fun isScout(post: JsonObject?): Boolean = post.str("campaign") == "scout-trend" || post.bool("noPost") == true

    /** The filter over the reply lists: every reply, report replies only, or the others. */
    val ONLY = listOf("all" to "All", "report" to "Report replies", "field" to "Other replies")
    fun keep(post: JsonObject, only: String): Boolean = only == "all" || (only == "report") == isReport(post)

    /** Field replies Approve All can send (#4579); trend drafts stay out (Save never posts). */
    fun approvable(post: JsonObject): Boolean = !isScout(post)

    /** Networks with at least one approvable waiting reply, for the Approve All menu. */
    fun approveAllNets(waiting: List<JsonObject>, names: Map<String, String>): List<Pair<String, String>> {
        val counts = waiting.filter(::approvable).groupingBy { it.str("network").orEmpty() }.eachCount().filterKeys { it.isNotEmpty() }
        return counts.keys.sortedBy { names[it] ?: it }.map { net ->
            val label = names[net] ?: net.replaceFirstChar { ch -> ch.titlecase() }
            net to "$label · ${counts[net]}"
        }
    }

    /** "Invites to the UPB report (upb.edu.co) · scores 84 · found by domain · card", or null for other replies. */
    fun reportLine(post: JsonObject): String? {
        val r = post.obj("report")
        if (!isReport(post) || r == null) return null
        val host = r.str("host").orEmpty()
        return listOf(
            "Invites to the ${r.str("name")?.ifEmpty { null } ?: host} report ($host)",
            "scores ${fmt(r.num("score"))}" + if (r.bool("shown") == true) "" else " (not named in the reply)",
            "found by ${r.str("match") ?: "?"}",
            r.str("format") ?: "link"
        ).joinToString(" · ") + profileLine(r)
    }

    /** The profile campaign's part (#2615, #3461): " · touch 2 of 4 (curious) · offer HI-… · posts under their latest post on approval", or "". */
    fun profileLine(r: JsonObject): String {
        if (r.str("match") != "profile") return ""
        return " · touch ${fmt(r.num("touch"))} of 4 (${r.str("tone").orEmpty()}) · offer ${r.str("offer").orEmpty()} · " +
            if (r.bool("latest") == true || r.bool("manual") == true) "posts under their latest post on approval" else "posts on approval"
    }
}

@Composable
private fun ReportBadge() {
    Text("Report reply", color = J.violet, fontSize = 11.sp, fontWeight = FontWeight.Medium,
        modifier = Modifier.background(J.violet.copy(alpha = 0.14f), RoundedCornerShape(50)).border(1.dp, J.violet.copy(alpha = 0.6f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp))
}

@Composable
private fun TrendBadge() {
    Text("Trend draft", color = J.amber, fontSize = 11.sp, fontWeight = FontWeight.Medium,
        modifier = Modifier.background(J.amber.copy(alpha = 0.14f), RoundedCornerShape(50)).border(1.dp, J.amber.copy(alpha = 0.6f), RoundedCornerShape(50)).padding(horizontal = 8.dp, vertical = 2.dp))
}

@Composable
private fun OnlyFilter(only: String, list: List<JsonObject>, pick: (String) -> Unit) {
    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
        Engagement.ONLY.forEach { (k, label) ->
            val n = list.count { Engagement.keep(it, k) }
            TextButton({ pick(k) }, modifier = Modifier.heightIn(min = 48.dp).semantics {
                contentDescription = if (k == only) "$label filter, $n waiting, selected" else "$label filter, $n waiting"
                testTag = "engagement_filter_$k"
            }) { Text(if (k == only) "[$label · $n]" else "$label · $n", color = if (k == only) J.cyan else J.muted, fontSize = 12.sp) }
        }
    }
}

private fun json(v: Any): JsonElement = when (v) { is Boolean -> JsonPrimitive(v); is Number -> JsonPrimitive(v); else -> JsonPrimitive(v.toString()) }

@Composable
fun EngagementScreen(s: UiState, vm: JarvisViewModel) {
    val ext = s.snapshot.obj("external")
    val g = ext.obj("engagement")?.takeIf { it.isOk() }
    var confirm by remember { mutableStateOf<PendingAction?>(null) }
    var all by rememberSaveable { mutableStateOf(false) }
    var only by rememberSaveable { mutableStateOf("all") }
    fun ask(text: String, run: () -> Unit) { confirm = PendingAction(text, run) }
    if (g == null) { Panel("Engagement", id = "engagement-wait") { Muted(ext.obj("engagement").str("error") ?: "Pull down to read the engagement scout.") }; return }
    val r = g.obj("report")
    val t = r.obj("totals")
    val waiting = g.objs("waiting")
    val paused = g.bool("paused") == true
    val live = g.bool("live") == true
    val last = g.obj("lastRun")
    val names = g.objs("networks").associate { (it.str("network") ?: "") to (it.str("name") ?: "") }
    val uri = LocalUriHandler.current

    Panel("Engagement", id = "engagement-summary") {
        KpiPairs(listOf(
            KpiData("In our field", fmt(t.num("candidates"))),
            KpiData("Likes planned", fmt(t.num("like"))),
            KpiData("Reposts planned", fmt(t.num("repost"))),
            KpiData("Follows planned", fmt(t.num("follow"))),
            KpiData(if (live) "Done" else "Done (dry run)", fmt(Engagement.carried(t, if (live) "done" else "dry")),
                delta = Engagement.carried(t, "dry").takeIf { live && it > 0 }?.let { "${fmt(it)} in the dry run" }),
            KpiData("Replies waiting", waiting.size.toString(), alert = waiting.isNotEmpty()),
            KpiData("Replies posted", fmt(t.num("posted")), delta = "${fmt((t.num("approved") ?: 0.0) + (t.num("edited") ?: 0.0))} approved"),
            KpiData("Approval rate", r.num("approvalRate")?.let { "${fmt(it)}%" } ?: "—"),
            KpiData("Scout", if (paused) "paused" else if (g.bool("stale") == true) "stale" else if (last == null) "never ran" else "running",
                delta = ago(last.str("at")), alert = paused || g.bool("stale") == true)
        ))
    }

    g.obj("pulse")?.let { pulse ->
        val level = pulse.str("level") ?: "green"
        Panel("System pulse · " + (pulse.str("label") ?: level), id = "engagement-pulse") {
            StatusRow(
                when (level) { "green" -> "good"; "red" -> "alert"; else -> "warn" },
                pulse.str("mode") ?: if (live) "live" else if (paused) "paused" else "dry",
                pulse.get("signedOut").strings().takeIf { it.isNotEmpty() }?.let { "Signed out: " + it.joinToString(", ") }
                    ?: (pulse.str("label") ?: level)
            )
            pulse.objs("kpis").forEach { k ->
                val kl = k.str("level") ?: "green"
                StatusRow(
                    when (kl) { "green" -> "good"; "red" -> "alert"; else -> "warn" },
                    k.str("label").orEmpty(),
                    listOfNotNull(k.str("value"), k.str("detail")).joinToString(" · ")
                )
            }
            pulse.get("needs").strings().takeIf { it.isNotEmpty() }?.let { Muted(it.joinToString(" · ")) }
            Muted("Dry run logs likes/reposts/follows; approved replies still post. Go live on API nets first (#4561).")
        }
    }

    Panel("Replies waiting for you" + if (waiting.isNotEmpty()) " · ${waiting.size}" else "", id = "engagement-waiting") {
        if (waiting.isEmpty()) { Muted(if (paused) "Paused: no replies are drafted." else "No reply is waiting. Drafts arrive here and as a push when the scout finds a post worth answering."); return@Panel }
        OnlyFilter(only, waiting) { only = it }
        val kept = waiting.filter { Engagement.keep(it, only) }
        val fieldWaiting = waiting.filter(Engagement::approvable)
        if (fieldWaiting.isNotEmpty()) ApproveAllMenu(fieldWaiting, names, s, vm, ::ask)
        if (kept.isEmpty()) Muted("None of the waiting replies is of this kind.")
        (if (all) kept else kept.take(Engagement.SHOWN)).forEach { p -> Draft(p, names, s, vm, ::ask) }
        if (kept.size > Engagement.SHOWN) TextButton({ all = !all }, modifier = Modifier.heightIn(min = 48.dp).semantics {
            contentDescription = if (all) "Show fewer waiting replies" else "Show all ${kept.size} waiting replies"
            testTag = if (all) "engagement_show_fewer" else "engagement_show_all"
        }) { Text(if (all) "Show fewer" else "Show all ${kept.size}", color = J.cyan, fontSize = 13.sp) }
        Muted("Approve sends a field reply (never a clipboard paste). Approve All approves every waiting field reply on a network (or all networks) at once (#4579). Trend drafts use Save (no post): the decision is stored and nothing goes to any network (#3814). An approved field reply posts at once on Bluesky, Mastodon and YouTube; on X, LinkedIn, Meta and TikTok it waits for the Mac's browser agent. A profile message with no fresh post goes under their latest post of the last year (#3461).")
    }

    g.obj("metaScout")?.let { meta ->
        Panel("Meta scout", id = "engagement-meta-scout") {
            val titles = mapOf("cloud" to "Cloud", "mac" to "Mac", "reddit" to "Reddit", "ownerTags" to "Owner tags", "students" to "Students", "telegram" to "Telegram")
            titles.keys.forEach { k ->
                val p = meta.obj("passes")?.obj(k)
                val ok = p?.bool("ok") == true
                StatusRow(if (ok) "good" else "alert", titles[k] ?: k, p?.str("label") ?: "—")
            }
            meta.obj("discovery")?.let { d ->
                KeyRow("Region pack", (d.str("packName") ?: d.str("pack") ?: "global") + if (d.bool("rotate") == true) " · auto" else " · pinned")
                d.num("topics")?.takeIf { it > 0 }?.let { KeyRow("Topic searches", fmt(it) + " this slot") }
            }
            meta.obj("fieldSweep")?.num("count")?.takeIf { it > 0 }?.let { KeyRow("Field sweep", fmt(it) + " proposals" + (meta.obj("fieldSweep")?.num("tender")?.takeIf { t -> t > 0 }?.let { " · ${fmt(it)} tender" } ?: "")) }
            meta.str("at")?.let { KeyRow("Last envelope", ago(it) ?: it) }
            (meta.get("needs") as? kotlinx.serialization.json.JsonArray)?.strings()?.takeIf { it.isNotEmpty() }?.let { Muted(it.joinToString(" · ")) }
            val learn = meta.obj("learn")
            val asks = learn.objs("openQuestions").ifEmpty { learn.objs("questions") }.mapNotNull { it.str("text") }.filter { it.isNotBlank() }
            if (asks.isNotEmpty()) Muted("Learning asks (#4237): " + asks.joinToString(" · ").take(280))
            else if ((learn.num("waiting") ?: 0.0) > 0.0) Muted("Learning (#4237): ${fmt(learn.num("waiting") ?: 0.0)} open asks.")
        }
    }

    Panel("Scout", id = "engagement-status") {
        KeyRow("State", if (paused) "paused" else "running", if (paused) J.pink else J.green)
        KeyRow("Likes, reposts, follows", if (live) "live" else "dry run", if (live) J.green else J.amber)
        last?.let { KeyRow("Done last run", if (live) "${fmt(it.num("done"))} done · ${fmt(it.num("posted"))} replies posted" else "${fmt(it.num("dry"))} dry · ${fmt(it.num("posted"))} replies posted") }
        KeyRow("Last run", ago(last.str("at")) ?: "never", if (g.bool("stale") == true) J.pink else J.text)
        KeyRow("New in field last run", fmt(last.num("fresh")))
        KeyRow("Replies drafted last run", fmt(last.num("drafted")))
        last.str("aiError")?.takeIf { it.isNotEmpty() }?.let { KeyRow("Gemini", it, J.pink) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            ActionButton(if (paused) "Resume" else "Pause everything", "eg:pause" in s.running) {
                ask(if (paused) "resume engagement" else "pause every engagement action, draft and push") {
                    vm.market("eg:pause", "engagement-settings", mapOf("settings" to JsonObject(mapOf("paused" to JsonPrimitive(!paused))))) { if (paused) "Engagement is running again." else "Engagement is paused." }
                }
            }
            ActionButton(if (live) "Back to a dry run" else "Go live", "eg:live" in s.running) {
                ask(if (live) "go back to a dry run, where planned actions are only logged" else "go live: planned likes, reposts and follows go out on the connected networks, within the daily caps") {
                    vm.market("eg:live", "engagement-settings", mapOf("settings" to JsonObject(mapOf("live" to JsonPrimitive(!live))))) { if (live) "Back to a dry run." else "Live: the next scout run carries out the plan." }
                }
            }
        }
        ActionButton("Run the scout now", "run:engagementScout" in s.running) {
            vm.act("run:engagementScout", "run-job", mapOf("job" to JsonPrimitive("engagementScout"))) { "The scout is running; pull down in a minute." }
        }
    }

    Accounts(g, s, vm, ::ask)

    Panel("Networks", id = "engagement-networks") {
        g.objs("networks").forEach { n ->
            val net = n.str("network").orEmpty()
            val reads = n.str("reads").orEmpty()
            StatusRow(if (reads == "API") "good" else if (reads.startsWith("needs")) "alert" else "info", n.str("name").orEmpty(),
                listOfNotNull(reads, n.num("lastRead")?.takeIf { it > 0 }?.let { "${fmt(it)} read last run" }, n.str("error")?.ifEmpty { null },
                    if (Engagement.LIMIT.containsKey(net)) Engagement.usage(g, net) else null, n.str("acts")).joinToString(" · "))
        }
    }

    g.obj("joins")?.let { joins ->
        Panel("Joins", id = "engagement-joins") {
            joins.obj("caps")?.keys?.forEach { net ->
                KeyRow(net.replaceFirstChar { it.uppercase() }, "${fmt(g.obj("used").obj(net).num("join") ?: 0.0)} of ${fmt(joins.obj("caps").num(net))} today · ${fmt(joins.obj("found").num(net) ?: 0.0)} found to join")
            }
            val log = joins.objs("log")
            if (log.isEmpty()) Muted("No join yet. The Mac finds groups with its topic searches and joins the best ones once live.")
            log.take(15).forEach { j ->
                StatusRow(when (j.str("status")) { "joined" -> "good"; "failed" -> "alert"; else -> "info" }, j.str("name").orEmpty(), Engagement.joinLine(j), j.str("url"))
            }
            Muted("One join a day for the first two weeks after the first live join, two in the third, then the daily cap in Settings. Telegram rows show bot-add after join.")
        }
    }

    g.obj("telegram")?.let { tg ->
        Panel("Telegram growth", id = "engagement-telegram") {
            val inv = tg.obj("invites")
            val bot = tg.obj("botAdd")
            val ask = tg.obj("botAsk")
            KeyRow("Advance", tg.str("advanceLabel") ?: "steady", when (tg.num("advance")?.toInt()) { 1 -> J.green; -1 -> J.pink; else -> J.text })
            KeyRow("Soft-invites waiting", fmt(inv.num("waiting") ?: 0.0))
            KeyRow("Soft-invites posted", fmt(inv.num("posted") ?: 0.0))
            KeyRow("Bot in field chats", fmt((bot.num("added") ?: 0.0) + (bot.num("already") ?: 0.0)))
            KeyRow("Needs admin ask", fmt(bot.num("needs_admin") ?: 0.0))
            KeyRow("Admin asks waiting", fmt(ask.num("waiting") ?: 0.0))
            val soft = tg.obj("softPull")
            val pull = soft.obj("pull")
            val listen = soft.obj("listen")
            val avoid = soft.obj("avoid")
            KeyRow("Soft-pull waiting (QA/tool)", fmt(pull.num("waiting") ?: 0.0))
            KeyRow("Soft-pull posted", fmt(pull.num("posted") ?: 0.0))
            KeyRow("Named @qalab_live", fmt(pull.num("qalab") ?: 0.0))
            KeyRow("Spam chats skipped", fmt(avoid.num("skipped") ?: 0.0))
            if ((listen.num("posted") ?: 0.0) > 0.0 || (soft.num("field") ?: 0.0) > 0.0)
                Muted("Soft-pull: listen posted ${fmt(listen.num("posted") ?: 0.0)} · field watched ${fmt(soft.num("field") ?: 0.0)}")
            tg.str("groupInviteLink")?.takeIf { it.isNotEmpty() }?.let { KeyRow("Discussion invite", "open", url = it) }
            tg.objs("flags").forEach { f ->
                StatusRow(when (f.str("level")) { "ok" -> "good"; "bad" -> "alert"; else -> "info" }, f.str("text").orEmpty(), "")
            }
            val scout = tg.obj("lastScout")
            if ((scout.num("candidates") ?: 0.0) > 0.0 || (scout.num("queued") ?: 0.0) > 0.0)
                KeyRow("Last scout", "${fmt(scout.num("candidates") ?: 0.0)} candidates · ${fmt(scout.num("queued") ?: 0.0)} queued")
            scout.str("error")?.takeIf { it.isNotEmpty() }?.let { KeyRow("Scout error", it, J.pink) }
            (tg.get("needs") as? JsonArray)?.strings()?.takeIf { it.isNotEmpty() }?.forEach { Muted(it) }
            if ((tg.get("needs") as? JsonArray)?.isEmpty() != false && tg.objs("flags").isEmpty())
                Muted("No Telegram action needed right now.")
        }
    }

    val daily = g.objs("daily")
    if (daily.isNotEmpty()) Panel("Per day", id = "engagement-daily") {
        Muted("Posts in our field")
        BarChart(daily.map { it.num("candidates") ?: 0.0 }, daily.map { it.str("day").orEmpty().takeLast(5) }, J.cyan)
        Muted("Replies drafted")
        BarChart(daily.map { it.num("drafted") ?: 0.0 }, daily.map { it.str("day").orEmpty().takeLast(5) }, J.amber)
        Muted(if (live) "Likes, reposts and follows done" else "Likes, reposts and follows in the dry run")
        BarChart(daily.map { it.num(if (live) "done" else "dry") ?: 0.0 }, daily.map { it.str("day").orEmpty().takeLast(5) }, J.pink)
    }

    ReportReplies(r, names, waiting.count { Engagement.isReport(it) }, only) { only = it }

    OwnerTagsPanel(g, s, vm, names, ::ask)

    Panel("Top posts in our field", id = "engagement-posts") {
        val allPosts = g.objs("posts")
        if (allPosts.isEmpty()) { Muted("No posts from our field in this range yet."); return@Panel }
        OnlyFilter(only, allPosts) { only = it }
        val posts = allPosts.filter { Engagement.keep(it, only) }
        if (posts.isEmpty()) Muted("No post of this kind in this range.")
        posts.take(15).forEach { p ->
            Column(Modifier.fillMaxWidth().padding(top = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(Engagement.headline(p, 140), fontWeight = FontWeight.Medium, fontSize = 14.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (Engagement.isReport(p)) ReportBadge()
                Muted(listOfNotNull(names[p.str("network")], Engagement.author(p).ifEmpty { null }, p.str("topic")).joinToString(" · ") + " · " + Engagement.metrics(p))
                p.str("about")?.takeIf { it.isNotEmpty() }?.let { Text(it, color = J.dim, fontSize = 12.sp) }
                Engagement.reportLine(p)?.let { Text(it, color = J.violet, fontSize = 12.sp) }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(Engagement.plan(p), color = if (p.str("verdict") == "engage") J.green else J.muted, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    p.str("url")?.takeIf { it.startsWith("https://") }?.let { url -> TextButton({ uri.openUri(url) }) { Text("Open", color = J.cyan, fontSize = 13.sp) } }
                }
            }
        }
    }

    Panel("Reply funnel", id = "engagement-funnel") {
        KeyRow("Drafted", fmt(t.num("drafted")))
        KeyRow("Approved", fmt(t.num("approved")), J.green)
        KeyRow("Edited and approved", fmt(t.num("edited")), J.green)
        KeyRow("Dismissed", fmt(t.num("dismissed")))
        KeyRow("Expired unanswered", fmt(t.num("expired")), if ((t.num("expired") ?: 0.0) > 0) J.amber else J.text)
        KeyRow("Posted", fmt(t.num("posted")))
        KeyRow("Average time to decide", r.num("avgDecideMin")?.let { "${fmt(it)} min" } ?: "—")
    }
    TopList("Topics", r.pairs("topics"), id = "engagement-topics")
    TopList("Languages", r.pairs("langs"), id = "engagement-langs")
    TopList("Trending keywords", r.pairs("tags").map { it.first.replace('_', ' ') to it.second }, id = "engagement-tags")
    TopList("Left alone, and why", r.pairs("skips").map { it.first.replace('_', ' ') to it.second }, id = "engagement-skips")
    TopList("Authors seen most", r.pairs("authors"), id = "engagement-authors")

    val approvedAll = g.objs("approved")
    if (approvedAll.isNotEmpty()) Panel("Approved replies", id = "engagement-approved") {
        OnlyFilter(only, approvedAll) { only = it }
        val approved = approvedAll.filter { Engagement.keep(it, only) }
        if (approved.isEmpty()) Muted("No approved reply of this kind.")
        approved.take(10).forEach { p ->
            val reply = p.obj("actions").obj("reply")
            val status = reply.str("status").orEmpty()
            StatusRow(when (status) { "posted" -> "good"; "failed" -> "alert"; else -> "info" }, "$status · " + (if (Engagement.isReport(p)) "Report reply · " else "") + (names[p.str("network")] ?: "") + " · " + Engagement.headline(p, 70),
                listOfNotNull(reply.str("draft"), reply.str("error")?.ifEmpty { null }).joinToString("\n"), url = reply.str("url")?.takeIf { it.startsWith("https://") })
        }
    }

    Panel("Reports", id = "engagement-reports") {
        g.objs("reports").forEach { x ->
            val tot = x.obj("totals")
            KeyRow("${x.str("period")} · ${x.str("to")}", "${fmt(tot.num("candidates"))} posts · ${fmt(tot.num("drafted"))} drafts · ${x.num("approvalRate")?.let { "${fmt(it)}%" } ?: "—"}")
        }
        if (g.objs("reports").isEmpty()) Muted("No report sent yet. The daily one goes out at 20:30.")
        // What went out, one row per send (#5470): who, where, when, how and the result.
        g.objs("reports").filter { it.objs("sends").isNotEmpty() }.take(7).forEach { x ->
            val sends = x.objs("sends")
            var open by rememberSaveable("sends-" + x.str("id")) { mutableStateOf(false) }
            TextButton({ open = !open }) { Text((if (open) "Hide" else "Show") + " what went out, ${x.str("to")} (${sends.size})", color = J.cyan, fontSize = 13.sp) }
            if (open) sends.forEach { m ->
                StatusRow(
                    if (m.str("status") == "failed") "alert" else "good",
                    Engagement.sendTitle(m),
                    Engagement.sendBody(m, Calls.whenText(m.str("at"))),
                    url = Engagement.sendUrl(m),
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("daily" to "Today", "weekly" to "Week", "monthly" to "Month").forEach { (period, label) ->
                ActionButton(label, "eg:report:$period" in s.running) {
                    ask("mail and push the $period engagement report now") {
                        vm.market("eg:report:$period", "engagement-report", mapOf("period" to json(period))) { out -> if (out.bool("sent") == true) "Sent: ${out.str("subject")}" else "Built, but the mail did not go out." }
                    }
                }
            }
        }
        Muted("Daily at 20:30, weekly on Sunday at 20:40, monthly on the 1st at 08:10, by email and push.")
    }

    Settings(g, s, vm, ::ask)
    Needs(g)
    ConfirmAction(confirm) { confirm = null }
}

@Composable
private fun ApproveAllMenu(
    fieldWaiting: List<JsonObject>,
    names: Map<String, String>,
    s: UiState,
    vm: JarvisViewModel,
    ask: (String, () -> Unit) -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val nets = Engagement.approveAllNets(fieldWaiting, names)
    val busy = "eg:approve-all" in s.running
    fun run(network: String, label: String, count: Int) {
        open = false
        ask("approve all $count waiting field ${if (count == 1) "reply" else "replies"} on $label") {
            vm.market(
                "eg:approve-all",
                "engagement-decide-all",
                mapOf("network" to json(network)),
            ) { out -> out.str("message") ?: "Approved." }
        }
    }
    Box {
        TextButton(
            { open = true },
            enabled = !busy,
            modifier = Modifier.semantics {
                contentDescription = "Approve All waiting field replies"
                testTag = "engagement_approve_all"
            },
        ) { Text(if (busy) "Approving…" else "Approve All ▾", color = J.cyan, fontSize = 13.sp, fontWeight = FontWeight.Medium) }
        DropdownMenu(open, { open = false }) {
            DropdownMenuItem(
                { Text("All · ${fieldWaiting.size}") },
                { run("all", "every network", fieldWaiting.size) },
                modifier = Modifier.semantics { testTag = "engagement_approve_all_all" },
            )
            nets.forEach { (net, label) ->
                val n = fieldWaiting.count { it.str("network") == net }
                DropdownMenuItem(
                    { Text(label) },
                    { run(net, names[net] ?: net, n) },
                    modifier = Modifier.semantics { testTag = "engagement_approve_all_$net" },
                )
            }
        }
    }
}

@Composable
private fun Draft(p: JsonObject, names: Map<String, String>, s: UiState, vm: JarvisViewModel, ask: (String, () -> Unit) -> Unit) {
    val key = p.str("key").orEmpty()
    val reply = p.obj("actions").obj("reply")
    val draft = reply.str("draft").orEmpty()
    val limit = Engagement.limit(p.str("network"))
    var text by rememberSaveable(key) { mutableStateOf(draft) }
    var open by rememberSaveable("open:$key") { mutableStateOf(false) }
    val uri = LocalUriHandler.current
    val busy = "eg:$key" in s.running
    Column(Modifier.fillMaxWidth().padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(Engagement.headline(p), fontWeight = FontWeight.Bold, fontSize = 14.sp, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(names[p.str("network")] ?: "", color = J.cyan, fontSize = 12.sp)
        }
        if (Engagement.isReport(p)) ReportBadge()
        if (Engagement.isScout(p)) TrendBadge()
        Muted(listOfNotNull(Engagement.author(p).ifEmpty { null }, p.str("topic"), p.str("lang")).joinToString(" · ") + " · " + Engagement.metrics(p))
        p.str("about")?.takeIf { it.isNotEmpty() }?.let { Text(it, fontSize = 13.sp) }
        Engagement.reportLine(p)?.let { Text(it, color = J.violet, fontSize = 12.sp) }
        p.obj("report").str("link")?.takeIf { it.startsWith("https://") }?.let { link -> TextButton({ uri.openUri(link) }) { Text("Open the report link", color = J.cyan, fontSize = 12.sp) } }
        p.obj("report").str("profile")?.takeIf { it.startsWith("https://") }?.let { link -> TextButton({ uri.openUri(link) }) { Text("Open their profile", color = J.cyan, fontSize = 12.sp) } }
        val chain = p.obj("chain")
        val ours = chain.str("ours")
        if (chain != null) Text("${Engagement.author(p)} commented on our ${if (chain.str("on") == "post") "post" else "reply"}" + (ours?.takeIf { it.isNotEmpty() }?.let { ": “$it”" } ?: ""), color = J.muted, fontSize = 12.sp)
        val what = if (chain != null) "comment" else "post"
        TextButton({ open = !open }) { Text(if (open) "Hide the $what" else "Show the $what", color = J.cyan, fontSize = 12.sp) }
        if (open) Text(p.str("text").orEmpty(), color = J.muted, fontSize = 12.sp)
        OutlinedTextField(text, { text = it.take(limit) }, label = { Text("Reply · ${text.length}/$limit") }, minLines = 3, modifier = Modifier.fillMaxWidth())
        Engagement.english(reply, text)?.let { Text(it, color = J.muted, fontSize = 12.sp) }
        val scout = Engagement.isScout(p)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            ActionButton(if (scout) "Save (no post)" else "Approve", busy) {
                val decision = Engagement.decision(draft, text, true)
                vm.market("eg:$key", "engagement-decide", mapOf("key" to json(key), "decision" to json(decision), "text" to json(text.trim()))) { out ->
                    out.str("message") ?: if (scout) "Saved. Nothing was posted." else "Approved."
                }
            }
            TextButton({ ask(if (scout) "dismiss this trend draft (nothing posts)" else "dismiss this reply draft") { vm.market("eg:$key", "engagement-decide", mapOf("key" to json(key), "decision" to json("dismiss"))) { "Dismissed." } } }, enabled = !busy) {
                Text("Dismiss", color = J.muted, fontSize = 13.sp)
            }
            p.str("url")?.takeIf { it.startsWith("https://") }?.let { url -> TextButton({ uri.openUri(url) }) { Text("Open", color = J.cyan, fontSize = 13.sp) } }
        }
        Muted((if (scout) "Never posts automatically · " else "") + "Expires ${ago(reply.str("expiresAt"))?.replaceFirstChar { it.lowercase() } ?: reply.str("expiresAt").orEmpty()}")
    }
}

/** Report replies (#2471): the invites' funnel over the range, the same numbers as the web panel. */
@Composable
private fun ReportReplies(r: JsonObject?, names: Map<String, String>, waiting: Int, only: String, pick: (String) -> Unit) {
    val iv = r.obj("invites")
    Panel("Report replies", id = "engagement-invites") {
        KeyRow("Sites looked for", fmt(iv.num("searched")))
        KeyRow("Posts naming a reviewed site", fmt(iv.num("matched")))
        KeyRow("Invites drafted", fmt(iv.num("drafted")))
        KeyRow("Waiting now", waiting.toString(), if (waiting > 0) J.amber else J.text)
        KeyRow("Approved", "${fmt((iv.num("approved") ?: 0.0) + (iv.num("edited") ?: 0.0))} (${fmt(iv.num("edited"))} edited)", J.green)
        KeyRow("Dismissed", fmt(iv.num("dismissed")))
        KeyRow("Posted", fmt(iv.num("posted")), J.green)
        iv.pairs("networks").takeIf { it.isNotEmpty() }?.let { nets -> Muted("Posts found: " + nets.joinToString(" · ") { "${names[it.first]?.ifEmpty { null } ?: it.first} ${fmt(it.second)}" }) }
        iv.pairs("skips").takeIf { it.isNotEmpty() }?.let { skips -> Muted("Left alone: " + skips.joinToString(" · ") { "${it.first.replace('_', ' ')} ${fmt(it.second)}" }) }
        TextButton({ pick(if (only == "report") "all" else "report") }) { Text(if (only == "report") "Show every reply" else "Show only report replies", color = J.cyan, fontSize = 13.sp) }
        Muted("Clicks, runs and payments per network and per post are on the Outreach tab; every Sunday a results ticket goes on the board.")
    }
}
/** The accounts the poster acts as (#1990): Connect opens YouTube's or Mastodon's sign-in; Bluesky takes an app password. */
@Composable
private fun Accounts(g: JsonObject, s: UiState, vm: JarvisViewModel, ask: (String, () -> Unit) -> Unit) {
    val uri = LocalUriHandler.current
    val accounts = g.objs("accounts")
    if (accounts.isEmpty()) return
    Panel("Accounts", id = "engagement-accounts") {
        accounts.forEach { a ->
            val net = a.str("network").orEmpty()
            val name = a.str("name").orEmpty()
            val connected = a.bool("connected") == true
            StatusRow(if (!connected) "alert" else if (a.str("error").isNullOrEmpty()) "good" else "warn", name, Engagement.account(a))
            if (net == "bluesky") {
                var handle by rememberSaveable { mutableStateOf(a.str("account")?.ifEmpty { null } ?: "qalaburlreview.bsky.social") }
                var password by remember { mutableStateOf("") }
                OutlinedTextField(handle, { handle = it.trim() }, label = { Text("Bluesky handle") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(password, { password = it.trim() }, label = { Text("App password (xxxx-xxxx-xxxx-xxxx)") }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                ActionButton(if (connected) "Replace" else "Connect Bluesky", "eg:connect:bluesky" in s.running || !Engagement.APP_PASSWORD.matches(password)) {
                    val sent = password
                    password = ""
                    vm.market("eg:connect:bluesky", "engagement-connect", mapOf("network" to json("bluesky"), "handle" to json(handle), "password" to json(sent))) { out -> out.str("message") ?: "Bluesky is connected." }
                }
                Muted("bsky.app > Settings > Privacy and security > App passwords. Never the account password.")
            } else if (net == "telegram") {
                var token by remember { mutableStateOf("") }
                OutlinedTextField(token, { token = it.trim() }, label = { Text("Bot token (123456789:AAE…)") }, singleLine = true,
                    visualTransformation = PasswordVisualTransformation(), modifier = Modifier.fillMaxWidth())
                ActionButton(if (connected) "Replace" else "Connect Telegram", "eg:connect:telegram" in s.running || !Engagement.BOT_TOKEN.matches(token)) {
                    val sent = token
                    token = ""
                    vm.market("eg:connect:telegram", "engagement-connect", mapOf("network" to json("telegram"), "token" to json(sent))) { out -> out.str("message") ?: "Telegram is connected." }
                }
                Muted("BotFather > /mybots > the bot > API Token. The bot answers in @qalab_live's discussion group, as its admin.")
            } else {
                ActionButton(if (connected) "Reconnect $name" else "Connect $name", "eg:connect:$net" in s.running) {
                    vm.connectEngagement(net) { url -> runCatching { uri.openUri(url) } }
                }
            }
            if (connected) TextButton({ ask("disconnect $name, so nothing goes out there") { vm.market("eg:connect:$net", "engagement-connect", mapOf("network" to json(net), "disconnect" to json(true))) { out -> out.str("message") ?: "Disconnected." } } }) {
                Text("Disconnect", color = J.muted, fontSize = 13.sp)
            }
        }
        Muted("X, LinkedIn, Facebook, Instagram, Threads and TikTok act through the Mac's browser agent (#1991). Sessions use a storageState vault (#4523): session-status offline, restore-sessions, or harvest --cdp from a headed Chrome — not Cookies SQLite; 429 holds ~12h. Mastodon is marked as a bot when it connects. Reddit answers under our r/QALabLiveReports posts through the Reddit app, synced every hour (#2614). In the field, Telegram and Reddit act as your own accounts through the same agent.")
    }
}

@Composable
private fun Settings(g: JsonObject, s: UiState, vm: JarvisViewModel, ask: (String, () -> Unit) -> Unit) {
    val c = g.obj("settings")
    val caps = remember(c) { Engagement.CAPS.associateWith { a -> mutableStateOf(fmt(c.obj("caps").num(a) ?: 0.0)) } }
    var competitors by rememberSaveable(c.toString()) { mutableStateOf((c?.get("competitors") as? JsonArray)?.joinToString("\n") { (it as? JsonPrimitive)?.content.orEmpty() }.orEmpty()) }
    Panel("Settings", id = "engagement-settings") {
        Muted("Daily caps per network")
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Engagement.ACTIONS.forEach { a ->
                val v = caps.getValue(a)
                OutlinedTextField(v.value, { v.value = it.filter(Char::isDigit).take(3) }, label = { Text(a, fontSize = 11.sp) }, singleLine = true, modifier = Modifier.weight(1f))
            }
        }
        caps.getValue("join").let { v ->
            OutlinedTextField(v.value, { v.value = it.filter(Char::isDigit).take(2) }, label = { Text("Joins a day on Telegram and Reddit (warmed up)") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        }
        OutlinedTextField(competitors, { competitors = it }, label = { Text("Competitors, never answered under") }, minLines = 3, modifier = Modifier.fillMaxWidth())
        ActionButton("Save settings", "eg:settings" in s.running) {
            ask("save the engagement caps and competitors") {
                val capsJson = JsonObject(caps.mapValues { (_, v) -> JsonPrimitive(v.value.toIntOrNull() ?: 0) })
                val list = JsonArray(competitors.split('\n').map { it.trim() }.filter { it.isNotEmpty() }.map { JsonPrimitive(it) })
                vm.market("eg:settings", "engagement-settings", mapOf("settings" to JsonObject(mapOf("caps" to capsJson, "competitors" to list)))) { "Settings saved." }
            }
        }
        c?.str("discoveryPack")?.let { KeyRow("Discovery pack", if (it == "auto") "auto (rotates each slot)" else it) }
        Muted("Score thresholds, Gemini's bar, region pack pin and our own handles are on the web tab.")
    }
}
