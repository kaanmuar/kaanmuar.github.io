package com.carlosandmunoz.jarvis.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okio.source
import java.io.File

/** The jarvis Cloud Function: one POST per op, the same API admin.html uses. Answers are kept on disk for offline use. */
class Api(private val dir: File, private val http: OkHttpClient, private val auth: Auth) {
    /** App entry: keeps answers under filesDir/jarvis. File ctor is for JVM tests (#4537). */
    constructor(context: Context, http: OkHttpClient, auth: Auth) :
        this(File(context.filesDir, "jarvis").apply { mkdirs() }, http, auth)

    init { dir.mkdirs() }

    class Saved(val json: JsonObject, val at: Long)

    private data class HttpOut(val json: JsonObject, val code: Int, val etag: String? = null)

    /** The screen in front (#2068): sent with every call, so the server knows the device and Ask fits its answer to it. */
    @Volatile var device: JsonObject? = null

    suspend fun call(op: String, days: Int, extra: Map<String, JsonElement> = emptyMap()): JsonObject {
        val body = buildJsonObject {
            put("op", op); put("days", days)
            device?.let { put("device", it) }
            extra.forEach { (k, v) -> put(k, v) }
        }.toString()
        val out = postWithRetry(body)
        return out.json
    }

    /** Calls an op and keeps its answer, so the app still shows the last numbers without a network. */
    suspend fun fetch(op: String, days: Int): Saved {
        if (op == "snapshot") return snapshot(days)
        return keep(op, days, call(op, days))
    }

    /** Each snapshot kept, as it is written: the open app shows what a push or the background refresh fetched. */
    val snapshots = MutableSharedFlow<Pair<Int, Saved>>(extraBufferCapacity = 4)
    private val merging = Mutex()

    /** The snapshot in sections (#2510, contract on #2507): the saved copy's versions go as `since` and only the
        sections that changed come back and are merged in; [only] limits them to the ones a push named. With no saved
        versions, or an answer that cannot be applied, it fetches the whole snapshot.
        #4531: sends If-None-Match; a 304 bumps the file's time without rewriting JSON. */
    suspend fun snapshot(days: Int, only: Collection<String> = emptyList()): Saved = merging.withLock {
        // #4535: disk parse + etag read stay off the main thread (widgets still use sync saved()).
        val kept = withContext(Dispatchers.IO) { saved("snapshot", days)?.json }
        val since = Sections.since(kept)
        val extra = (if (since == null) emptyMap() else mapOf("since" to since)) +
            if (only.isEmpty()) emptyMap() else mapOf("only" to JsonArray(only.map(::JsonPrimitive)))
        val body = buildJsonObject {
            put("op", "snapshot"); put("days", days)
            device?.let { put("device", it) }
            extra.forEach { (k, v) -> put(k, v) }
        }.toString()
        val etag = withContext(Dispatchers.IO) {
            etagFile(days).takeIf { it.exists() }?.readText()?.trim()?.takeIf { it.isNotEmpty() }
        }
        val out = postWithRetry(body, etag)
        if (out.code == 304 && kept != null) {
            out.etag?.let { writeEtag(days, it) }
            return touch("snapshot", days, kept).also { snapshots.tryEmit(days to it) }
        }
        val answer = out.json
        if (answer.bool("ok") == false) throw IllegalStateException(answer.str("error") ?: answer.str("message") ?: "Jarvis could not answer (${out.code}).")
        val json = if (answer.bool("delta") != true) answer else Sections.apply(kept, answer) ?: call("snapshot", days)
        out.etag?.let { writeEtag(days, it) }
        keep("snapshot", days, json).also { snapshots.tryEmit(days to it) }
    }

    private suspend fun keep(op: String, days: Int, json: JsonObject): Saved {
        withContext(Dispatchers.IO) { file(op, days).writeText(json.toString()) }
        return Saved(json, System.currentTimeMillis())
    }

    /** Confirm the kept snapshot is still current (#4531 304): bump mtime so resume TTL resets. */
    private suspend fun touch(op: String, days: Int, json: JsonObject): Saved = withContext(Dispatchers.IO) {
        val f = file(op, days)
        val now = System.currentTimeMillis()
        if (f.exists()) f.setLastModified(now) else f.writeText(json.toString())
        Saved(json, now)
    }

    /** Changes a kept answer in place (a processes push, #2548), keeping its time so it does not look freshly fetched. */
    fun patchSaved(op: String, days: Int, edit: (JsonObject) -> JsonObject) {
        val f = file(op, days)
        if (!f.exists()) return
        val at = f.lastModified()
        runCatching { f.writeText(edit(JSON.parseToJsonElement(f.readText()) as JsonObject).toString()); f.setLastModified(at) }
    }

    fun saved(op: String, days: Int): Saved? {
        val f = file(op, days)
        if (!f.exists()) return null
        return runCatching { Saved(JSON.parseToJsonElement(f.readText()) as JsonObject, f.lastModified()) }.getOrNull()
    }

    /** Share to post (#1420): streams a photo or video into Firebase Storage as the owner; storage.rules allow only social-inbox/. */
    suspend fun upload(path: String, type: String, length: Long, open: () -> java.io.InputStream) = withContext(Dispatchers.IO) {
        val body = object : okhttp3.RequestBody() {
            override fun contentType() = type.toMediaType()
            override fun contentLength() = length
            override fun writeTo(sink: okio.BufferedSink) { open().use { sink.writeAll(it.source()) } }
        }
        val url = "https://firebasestorage.googleapis.com/v0/b/$BUCKET/o?name=" + java.net.URLEncoder.encode(path, "UTF-8")
        val req = Request.Builder().url(url).header("Authorization", "Firebase " + auth.token()).post(body).build()
        http.newBuilder().writeTimeout(10, java.util.concurrent.TimeUnit.MINUTES).build().newCall(req).execute().use { res ->
            if (!res.isSuccessful) throw IllegalStateException("The upload failed (${res.code}).")
        }
    }

    fun forget() { dir.listFiles()?.forEach { it.delete() } }

    private fun file(op: String, days: Int) = File(dir, "$op-$days.json")
    private fun etagFile(days: Int) = File(dir, "snapshot-$days.etag")
    private fun writeEtag(days: Int, tag: String) { runCatching { etagFile(days).writeText(tag) } }

    /** Retries when Cloud Functions or Firestore answer with a quota / 429 (#5340). */
    private suspend fun postWithRetry(body: String, ifNoneMatch: String? = null): HttpOut {
        var last: HttpOut? = null
        QUOTA_WAITS_MS.forEachIndexed { attempt, waitMs ->
            var out = send(body, auth.token(), ifNoneMatch)
            if (out.code == 401 || out.code == 403) out = send(body, auth.token(force = true), ifNoneMatch)
            last = out
            if (out.code == 401 || out.code == 403) throw Auth.AuthError(out.json.str("error") ?: "Sign in with the owner account.")
            if (out.code == 304) return out
            val json = out.json
            if (json.bool("ok") != false) return out
            if (!quotaAnswer(out.code, json) || attempt >= QUOTA_WAITS_MS.lastIndex) {
                throw IllegalStateException(quotaMessage(json) ?: json.str("message") ?: "Jarvis could not answer (${out.code}).")
            }
            delay(waitMs)
        }
        val out = last ?: send(body, auth.token(), ifNoneMatch)
        if (out.code == 401 || out.code == 403) throw Auth.AuthError(out.json.str("error") ?: "Sign in with the owner account.")
        if (out.json.bool("ok") == false) throw IllegalStateException(quotaMessage(out.json) ?: out.json.str("message") ?: "Jarvis could not answer (${out.code}).")
        return out
    }

    private fun quotaAnswer(code: Int, json: JsonObject): Boolean {
        if (code == 429 || code == 503) return true
        if (json.bool("quota") == true) return true
        val err = json.str("error").orEmpty()
        return QUOTA_RX.containsMatchIn(err)
    }

    private fun quotaMessage(json: JsonObject): String? {
        if (json.bool("quota") == true) return json.str("error") ?: QUOTA_NOTE
        val err = json.str("error").orEmpty()
        return if (QUOTA_RX.containsMatchIn(err)) QUOTA_NOTE + if (err.isBlank()) "" else " ($err)" else err.ifBlank { null }
    }

    private suspend fun send(body: String, token: String, ifNoneMatch: String? = null): HttpOut = withContext(Dispatchers.IO) {
        val req = Request.Builder().url(ENDPOINT)
            .header("Authorization", "Bearer $token")
            .apply { if (!ifNoneMatch.isNullOrBlank()) header("If-None-Match", ifNoneMatch) }
            .post(body.toRequestBody(Auth.JSON_TYPE)).build()
        http.newCall(req).execute().use { res ->
            val etag = res.header("ETag")
            if (res.code == 304) return@use HttpOut(JsonObject(emptyMap()), 304, etag)
            val text = res.body?.string() ?: ""
            val json = runCatching { JSON.parseToJsonElement(text) as JsonObject }.getOrNull()
                ?: JsonObject(mapOf("ok" to JsonPrimitive(false), "error" to JsonPrimitive("No answer (${res.code})")))
            HttpOut(json, res.code, etag)
        }
    }

    companion object {
        const val ENDPOINT = "https://us-central1-carlosm-interactive-cv.cloudfunctions.net/jarvis"
        const val BUCKET = "carlosm-interactive-cv.firebasestorage.app"
        private val QUOTA_RX = Regex("""quota|RESOURCE_EXHAUSTED|resource-exhausted|\b429\b|rate.?limit|throttl""", RegexOption.IGNORE_CASE)
        private val QUOTA_WAITS_MS = longArrayOf(2000, 5000, 12000)
        private const val QUOTA_NOTE = "A Google Cloud rate limit blocked this; wait a minute and try again."
    }
}
