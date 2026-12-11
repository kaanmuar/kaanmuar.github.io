package com.carlosandmunoz.jarvis.ui

import android.content.Context
import android.content.SharedPreferences
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import kotlinx.coroutines.withTimeoutOrNull
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.layout.layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.unit.Constraints
import androidx.compose.foundation.horizontalScroll
import kotlin.math.roundToInt
import kotlinx.coroutines.delay
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.LocalTextStyle
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.UnfoldLess
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.Alignment
import androidx.compose.ui.graphics.drawscope.DrawScope
import com.carlosandmunoz.jarvis.data.bool
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.carlosandmunoz.jarvis.data.fmt
import com.carlosandmunoz.jarvis.data.num
import com.carlosandmunoz.jarvis.data.prim
import com.carlosandmunoz.jarvis.data.str
import com.carlosandmunoz.jarvis.data.text
import kotlinx.serialization.json.JsonObject

val Mono = FontFamily.Monospace

/** Which panels are folded, kept on this phone across launches. */
object Folds {
    private var prefs: SharedPreferences? = null
    private val shut = mutableStateMapOf<String, Boolean>()
    private val seen = mutableSetOf<String>()

    fun load(context: Context) {
        if (prefs != null) return
        prefs = context.applicationContext.getSharedPreferences("jarvis_ui", Context.MODE_PRIVATE).also { p ->
            p.getStringSet("folded", emptySet())?.forEach { shut[it] = true }
        }
    }

    fun seen(key: String) { seen += key }
    fun isShut(key: String) = shut[key] == true
    fun any() = shut.isNotEmpty()
    fun set(key: String, folded: Boolean) { if (folded) shut[key] = true else shut.remove(key); save() }
    fun all(folded: Boolean) { if (folded) seen.forEach { shut[it] = true } else shut.clear(); save() }
    private fun save() { prefs?.edit()?.putStringSet("folded", shut.keys.toSet())?.apply() }
}

/** #4349: shared arm so ± show after ~2s hold; another ~2s hold elsewhere saves and clears. */
object ResizeArm {
    private val _id = mutableStateOf<String?>(null)
    var id: String?
        get() = _id.value
        private set(v) { _id.value = v }
    fun arm(panelId: String) { id = panelId }
    fun disarm() { id = null }
}

private const val RESIZE_ARM_MS = 2000L

/** Still hold for [ms]; invokes [onHold] then waits for lift. Move beyond slop cancels. */
suspend fun androidx.compose.ui.input.pointer.PointerInputScope.detectArmHold(
    ms: Long = RESIZE_ARM_MS,
    onHold: () -> Unit
) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false)
        val slop = viewConfiguration.touchSlop
        val finished = withTimeoutOrNull(ms) {
            while (true) {
                val event = awaitPointerEvent(PointerEventPass.Main)
                val change = event.changes.firstOrNull { it.id == down.id } ?: return@withTimeoutOrNull false
                if (!change.pressed) return@withTimeoutOrNull false
                if ((change.position - down.position).getDistance() > slop) return@withTimeoutOrNull false
            }
            @Suppress("UNREACHABLE_CODE")
            false
        }
        if (finished == null) {
            onHold()
            waitForUpOrCancellation()
        }
    }
}

/** An icon, so the Briefing header keeps room for its own action in a phone-wide column. */
@Composable
fun FoldAllButton(modifier: Modifier = Modifier) {
    val open = !Folds.any()
    IconButton(onClick = { Folds.all(open) }, modifier = modifier.size(48.dp).semantics { testTag = "briefing_fold_all" }) {
        Icon(if (open) Icons.Filled.UnfoldLess else Icons.Filled.UnfoldMore, if (open) "Collapse all" else "Expand all", tint = J.cyan, modifier = Modifier.size(20.dp))
    }
}

@Composable
fun Panel(title: String, modifier: Modifier = Modifier, trailing: (@Composable () -> Unit)? = null, key: String = title, id: String = Layouts.slug(title),
            charts: Boolean = false, onChartStretch: (() -> Unit)? = null, plate: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    val context = LocalContext.current
    remember { Folds.load(context) }
    Folds.seen(key)
    val folded = Folds.isShut(key)
    val turn by animateFloatAsState(if (folded) -90f else 0f, tween(200), label = "fold")
    val dense = LocalDense.current
    val tab = LocalLayoutTab.current
    val saved = LocalLayout.current
    val saveSize = LocalSavePanelSize.current
    // Stretch (#3569) sets chart height; on a plate (#3978 / #4207) it is the 3×1 / 3×2 / 3×3 scale — 3×2 on a phone, 3×3 unfolded.
    val columns = LocalColumns.current
    val chartSeen = remember { mutableStateOf(false) }
    val markChart = remember { { chartSeen.value = true } }
    val stretch = LocalLayout.current?.stretch?.get(id)?.let { if (plate) Layouts.plateScale(it) else it.coerceIn(1, 3) }
        ?: when {
            plate -> Layouts.plateDefault(columns)
            charts || chartSeen.value -> Layouts.chartDefault(columns)
            else -> 1
        }
    val cycleAll = LocalCycleStretch.current
    val cycle = onChartStretch ?: cycleAll?.let { c -> { c(id, stretch, if (plate) Layouts.PLATE_MAX else 3) } }
    if (tab != null) Arrange.seen(tab, id, title)
    val stored = saved?.size?.get(id) ?: Layouts.Size()
    var live by remember(id, stored) { mutableStateOf(stored) }
    // #3673 / #4349: resize ± stay off until a ~2s hold; another ~2s hold saves and disarms.
    val armed = ResizeArm.id == id
    LaunchedEffect(stored) { live = stored }
    LaunchedEffect(tab) { ResizeArm.disarm() }
    // Pinch has no drag-end; debounce a save when the live size settles away from the stored one.
    LaunchedEffect(live, saveSize) {
        if (saveSize == null || live == stored) return@LaunchedEffect
        delay(450)
        if (live != stored) saveSize(id, live)
    }
    val editing = Arrange.movable(tab, id)
    val dragging = Arrange.dragging.value == id
    val canResize = !folded && !editing && saveSize != null
    DisposableEffect(editing, id) {
        if (!editing) Arrange.bounds.remove(id)
        onDispose { Arrange.bounds.remove(id) }
    }
    Box(
        Modifier.then(PanelIdElement(id)).then(modifier).then(if (plate) Modifier.layoutId(WIDE) else Modifier)
            // #3709: continuous width on the card itself (east/west was a no-op when only scaleY ran).
            .then(
                if (live.w == 1f) Modifier.fillMaxWidth()
                else Modifier.layout { measurable, constraints ->
                    val tw = (constraints.maxWidth * live.w).roundToInt().coerceAtLeast(1)
                    val p = measurable.measure(Constraints(minWidth = tw, maxWidth = tw))
                    layout(tw, p.height) { p.place(0, 0) }
                }
            )
            .padding(horizontal = if (dense) 7.dp else 14.dp, vertical = if (dense) 5.dp else 8.dp)
            .reveal()
            .glass()
            .animateContentSize(tween(320, easing = FastOutSlowInEasing))
            .then(if (dragging) Modifier.border(1.dp, J.cyan.copy(alpha = 0.75f), RoundedCornerShape(12.dp)) else Modifier)
            .graphicsLayer {
                if (dragging) {
                    alpha = 0.92f
                    scaleX = 1.02f
                    scaleY = 1.02f
                }
            }
            .then(
                if (!editing) Modifier
                else Modifier.onGloballyPositioned { coords ->
                    Arrange.bounds[id] = coords.boundsInWindow()
                }
            )
            .then(
                when {
                    // #4350: while Edit layout is on, long-press the section and drag to reorder (resize stays off).
                    editing -> Modifier.pointerInput(id) {
                        var finger = Offset.Zero
                        detectDragGesturesAfterLongPress(
                            onDragStart = { start ->
                                val origin = Arrange.bounds[id]?.topLeft ?: Offset.Zero
                                finger = origin + start
                                Arrange.dragStart(id)
                            },
                            onDragEnd = { Arrange.dragEnd() },
                            onDragCancel = { Arrange.dragEnd() },
                            onDrag = { change, amount ->
                                change.consume()
                                finger += amount
                                Arrange.dragAt(id, finger)
                            }
                        )
                    }
                    !canResize -> Modifier
                    !armed -> Modifier.pointerInput(id) {
                        detectArmHold {
                            // Another panel already armed: this hold is "elsewhere" → save already flushed; disarm.
                            if (ResizeArm.id != null) ResizeArm.disarm()
                            else ResizeArm.arm(id)
                        }
                    }
                    else -> Modifier
                        .border(1.dp, J.cyan.copy(alpha = 0.55f), RoundedCornerShape(12.dp))
                        .pointerInput(id, live) {
                            detectArmHold {
                                saveSize?.invoke(id, live)
                                ResizeArm.disarm()
                            }
                        }
                        .pointerInput(id, live) {
                            detectTransformGestures { _, _, zoom, _ ->
                                if (zoom == 1f) return@detectTransformGestures
                                live = Layouts.clampSize(live.h * zoom, live.w * (1f + (zoom - 1f) * 0.5f))
                            }
                        }
                }
            )
    ) {
        Column(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = if (dense) 11.dp else 16.dp, vertical = if (dense) 10.dp else 14.dp)
                .then(
                    if (live.h == 1f) Modifier
                    else Modifier.layout { measurable, constraints ->
                        val p = measurable.measure(constraints)
                        val h = (p.height * live.h).roundToInt().coerceAtLeast(1)
                        layout(p.width, h) {
                            p.placeWithLayer(0, 0) {
                                scaleY = live.h
                                transformOrigin = TransformOrigin(0f, 0f)
                            }
                        }
                    }
                ),
            verticalArrangement = Arrangement.spacedBy(if (dense) 8.dp else 10.dp)
        ) {
            Row(
                Modifier.clickable(onClickLabel = if (folded) "Expand" else "Collapse") { Folds.set(key, !folded) },
                verticalAlignment = Alignment.CenterVertically
            ) {
                CubeGlyph()
                Spacer(Modifier.width(8.dp))
                Text(title.uppercase(), color = J.cyan, fontFamily = Mono, fontSize = 12.sp, letterSpacing = 1.5.sp, fontWeight = FontWeight.SemiBold,
                    style = LocalTextStyle.current.copy(shadow = Shadow(J.cyan.copy(alpha = 0.6f), blurRadius = 12f)))
                Spacer(Modifier.width(6.dp))
                Text("▾", color = J.cyan, fontSize = 13.sp, modifier = Modifier.rotate(turn))
                Spacer(Modifier.width(8.dp))
                Box(Modifier.weight(1f).height(1.dp).background(Brush.horizontalGradient(listOf(J.cyan.copy(alpha = 0.45f), Color.Transparent))))
                if ((plate || charts || chartSeen.value) && cycle != null) {
                    TextButton(onClick = cycle, modifier = Modifier.heightIn(min = 40.dp).semantics { contentDescription = if (plate) "Panel size 3 by $stretch" else "Chart height $stretch of 3" }) {
                        Text(if (plate) "3×$stretch" else "↕$stretch", color = J.cyan, fontFamily = Mono, fontSize = 12.sp)
                    }
                }
                trailing?.let { Spacer(Modifier.width(8.dp)); it() }
            }
            if (tab != null && Arrange.movable(tab, id)) PanelTools(tab, id, title)
            if (!folded) androidx.compose.runtime.CompositionLocalProvider(LocalPanelStretch provides stretch, LocalChartFlag provides markChart) { content() }
        }
        // Edge expand/contract (#4338 / #4349): ± + drag after ~2s arm; neighbors reflow via Masonry.
        if (canResize && armed) {
            val commit = { next: Layouts.Size -> live = next; saveSize!!(id, next) }
            val step = { edge: Char, expand: Boolean -> commit(Layouts.stepSize(live, edge, expand)) }
            PanelEdgeSteps(Alignment.TopCenter, horizontal = true, onContract = { step('n', false) }, onExpand = { step('n', true) }, label = title)
            PanelEdgeSteps(Alignment.BottomCenter, horizontal = true, onContract = { step('s', false) }, onExpand = { step('s', true) }, label = title)
            PanelEdgeSteps(Alignment.CenterStart, horizontal = false, onContract = { step('w', false) }, onExpand = { step('w', true) }, label = title)
            PanelEdgeSteps(Alignment.CenterEnd, horizontal = false, onContract = { step('e', false) }, onExpand = { step('e', true) }, label = title)
            val edge = 14.dp
            val strip = J.cyan.copy(alpha = 0.22f)
            val dragCommit = { saveSize!!(id, live) }
            Box(
                Modifier.align(Alignment.TopCenter).fillMaxWidth(0.64f).height(edge)
                    .pointerInput(id, live) {
                        detectDragGestures(
                            onDragEnd = dragCommit,
                            onDragCancel = dragCommit,
                            onDrag = { change, drag ->
                                change.consume()
                                live = Layouts.clampSize(live.h - drag.y / size.height.coerceAtLeast(1).toFloat(), live.w)
                            }
                        )
                    }
                    .background(strip)
            )
            Box(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth(0.64f).height(edge)
                    .pointerInput(id, live) {
                        detectDragGestures(
                            onDragEnd = dragCommit,
                            onDragCancel = dragCommit,
                            onDrag = { change, drag ->
                                change.consume()
                                live = Layouts.clampSize(live.h + drag.y / size.height.coerceAtLeast(1).toFloat(), live.w)
                            }
                        )
                    }
                    .background(strip)
            )
            Box(
                Modifier.align(Alignment.CenterStart).fillMaxHeight(0.64f).width(edge)
                    .pointerInput(id, live) {
                        detectDragGestures(
                            onDragEnd = dragCommit,
                            onDragCancel = dragCommit,
                            onDrag = { change, drag ->
                                change.consume()
                                live = Layouts.clampSize(live.h, live.w - drag.x / size.width.coerceAtLeast(1).toFloat())
                            }
                        )
                    }
                    .background(strip)
            )
            Box(
                Modifier.align(Alignment.CenterEnd).fillMaxHeight(0.64f).width(edge)
                    .pointerInput(id, live) {
                        detectDragGestures(
                            onDragEnd = dragCommit,
                            onDragCancel = dragCommit,
                            onDrag = { change, drag ->
                                change.consume()
                                live = Layouts.clampSize(live.h, live.w + drag.x / size.width.coerceAtLeast(1).toFloat())
                            }
                        )
                    }
                    .background(strip)
            )
        }
    }
}

/** − / + on one panel edge (#4338); [horizontal] for north/south, vertical stack for east/west. */
@Composable
private fun BoxScope.PanelEdgeSteps(
    align: Alignment,
    horizontal: Boolean,
    onContract: () -> Unit,
    onExpand: () -> Unit,
    label: String
) {
    val chip = Modifier
        .size(28.dp)
        .clip(RoundedCornerShape(6.dp))
        .background(J.cyan.copy(alpha = 0.18f))
        .border(1.dp, J.cyan.copy(alpha = 0.55f), RoundedCornerShape(6.dp))
    val btn: @Composable (String, String, () -> Unit) -> Unit = { mark, desc, act ->
        Box(
            chip
                .clickable(onClickLabel = desc, onClick = act)
                .semantics { contentDescription = desc },
            contentAlignment = Alignment.Center
        ) {
            Text(mark, color = J.cyan, fontFamily = Mono, fontSize = 14.sp, fontWeight = FontWeight.Bold)
        }
    }
    if (horizontal) {
        Row(
            Modifier.align(align).padding(horizontal = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            btn("−", "Contract $label", onContract)
            btn("+", "Expand $label", onExpand)
        }
    } else {
        Column(
            Modifier.align(align).padding(vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            btn("−", "Contract $label", onContract)
            btn("+", "Expand $label", onExpand)
        }
    }
}

@Composable
fun Muted(text: String, modifier: Modifier = Modifier, maxLines: Int = Int.MAX_VALUE) = Text(text, color = J.muted, fontSize = 13.sp, modifier = modifier, maxLines = maxLines, overflow = TextOverflow.Ellipsis)

@Composable
fun Kpi(label: String, value: String, modifier: Modifier = Modifier, delta: String? = null, dir: Int = 0, alert: Boolean = false, labelLines: Int = 1,
        open: Boolean = false, onClick: (() -> Unit)? = null) {
    val edge = if (alert) J.pink else J.cyan
    Column(
        modifier
            .let { m -> onClick?.let { m.heightIn(min = 48.dp).clickable(onClickLabel = if (open) "Hide the list" else "List them", onClick = it) } ?: m }
            .tilt()
            .clip(RoundedCornerShape(8.dp))
            .background(Brush.verticalGradient(listOf(edge.copy(alpha = 0.10f), Color(0x66020A10))))
            .border(if (open) 2.dp else 1.dp, if (open) Brush.linearGradient(listOf(J.cyan, J.cyan)) else Brush.linearGradient(listOf(edge.copy(alpha = if (alert) 0.9f else 0.45f), J.line.copy(alpha = 0.15f))), RoundedCornerShape(8.dp))
            .drawBehind {
                drawRect(edge.copy(alpha = 0.22f), Offset.Zero, Size(9.dp.toPx(), size.height))
                drawRect(edge, Offset.Zero, Size(3.dp.toPx(), size.height))
            }
            .padding(start = 14.dp, end = 10.dp, top = 10.dp, bottom = 10.dp)
    ) {
        Text(label.uppercase() + if (onClick == null) "" else if (open) " ▾" else " ▸", color = J.muted, fontFamily = Mono, fontSize = 10.sp, letterSpacing = 0.8.sp, maxLines = labelLines, overflow = TextOverflow.Ellipsis)
        CountUp(value) {
            Text(it, color = if (alert) J.pink else J.text, fontSize = if (LocalDense.current) 19.sp else 24.sp, fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis,
                style = LocalTextStyle.current.copy(shadow = Shadow(edge.copy(alpha = 0.45f), blurRadius = 16f)))
        }
        if (!delta.isNullOrBlank()) Text(delta, color = when { dir > 0 -> J.green; dir < 0 -> J.pink; else -> J.muted }, fontFamily = Mono, fontSize = 12.sp)
    }
}

/** KPIs in two columns, from the {label, value, delta, dir, alert} objects jarvis-core builds. */
@Composable
fun KpiGrid(kpis: List<JsonObject>) {
    KpiPairs(kpis.map(::kpiOf))
}

/** A KPI the snapshot built (label, value, delta, dir, alert). */
fun kpiOf(k: JsonObject) = KpiData(k.str("label") ?: "", k.prim("value").text(), k.str("delta"), k.num("dir")?.toInt() ?: 0, k.prim("alert")?.content == "true")

/** [drill] (#2807): the key a tap on this KPI opens in its panel's drill-down. */
data class KpiData(val label: String, val value: String, val delta: String? = null, val dir: Int = 0, val alert: Boolean = false, val drill: String? = null)

@Composable
fun KpiPairs(items: List<KpiData>, open: String? = null, onDrill: ((String) -> Unit)? = null) {
    items.chunked(2).forEach { row ->
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            row.forEach { k -> Kpi(k.label, k.value, Modifier.weight(1f), k.delta, k.dir, k.alert, open = k.drill != null && k.drill == open, onClick = if (k.drill != null && onDrill != null) ({ onDrill(k.drill) }) else null) }
            if (row.size == 1) Spacer(Modifier.weight(1f))
        }
    }
}

/** Shared chart prefs (#3569), saved in jarvis_settings and read from the snapshot. */
object ChartPrefs {
    data class Prefs(val grid: String = "micro", val fill: Boolean = true, val height: String = "m")
    fun clean(o: JsonObject?): Prefs {
        if (o == null) return Prefs()
        val grid = when (o.str("grid")) { "off", "major", "micro" -> o.str("grid")!!; else -> "micro" }
        val height = when (o.str("height")) { "s", "m", "l" -> o.str("height")!!; else -> "m" }
        val fill = o.bool("fill") != false
        return Prefs(grid, fill, height)
    }

    fun baseHeight(p: Prefs, stretch: Int = 1): Int = scaled(when (p.height) { "s" -> 100; "l" -> 190; else -> 130 }, stretch)

    /** [base] dp tall at stretch 1, 1.45 times at 2 and twice at 3 (#3978: also for charts that fix their own height). */
    fun scaled(base: Int, stretch: Int = 1): Int = (base * when (stretch) { 2 -> 1.45; 3 -> 2.0; else -> 1.0 }).toInt()
    fun plot(p: Prefs, height: Int?, stretch: Int = 1): Int = if (height != null) scaled(height, stretch) else baseHeight(p, stretch)
}

val LocalChartPrefs = compositionLocalOf { ChartPrefs.Prefs() }
val LocalPanelStretch = compositionLocalOf { 1 }
/** Cycles a panel's stretch: (panel id, what it shows now, highest value). Set inside a tab (#3978); every chart panel then gets its ↕ button. */
val LocalCycleStretch = compositionLocalOf<((String, Int, Int) -> Unit)?> { null }
/** A chart calls this so its panel shows the ↕ button without each panel saying `charts = true` (#3978). */
val LocalChartFlag = compositionLocalOf<() -> Unit> { {} }

@Composable
internal fun ChartSeen() {
    val flag = LocalChartFlag.current
    androidx.compose.runtime.SideEffect { flag() }
}

/**
 * The 3×1 / 3×2 / 3×3 plate's pan strip (#3978, #4207): [content] gets the width to draw at, [scale] times the panel's. At 1 it is
 * the plain panel width; at 2 or 3 it is that many times as wide in a strip that pans sideways, starting centred, so a map's or
 * grid's small print grows with it.
 */
@Composable
fun Enlarged(scale: Int, scroll: androidx.compose.foundation.ScrollState = androidx.compose.foundation.rememberScrollState(), content: @Composable (androidx.compose.ui.unit.Dp) -> Unit) {
    val s = Layouts.plateScale(scale)
    androidx.compose.foundation.layout.BoxWithConstraints(Modifier.fillMaxWidth()) {
        val view = maxWidth
        val px = with(androidx.compose.ui.platform.LocalDensity.current) { view.toPx() }
        LaunchedEffect(s, px) { scroll.scrollTo(if (s > 1) (px * (s - 1) / 2).roundToInt() else 0) }
        Box(if (s > 1) Modifier.horizontalScroll(scroll) else Modifier) { Box(Modifier.width(view * s)) { content(view * s) } }
    }
}

object PlateMath {
    /** The tap's x as a fraction of the visible strip, from its x in the drawn width, the scroll and the scale. */
    fun viewFraction(x: Float, scrollPx: Int, drawnW: Float, scale: Int): Float = ((x - scrollPx) / (drawnW / Layouts.plateScale(scale))).coerceIn(0f, 1f)
}

internal fun DrawScope.chartMicroGrid(grid: String) {
    if (grid == "off") return
    listOf(0f, 0.5f, 1f).forEach { f ->
        drawLine(J.line.copy(alpha = 0.28f), Offset(0f, size.height * f), Offset(size.width, size.height * f), 1f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(6f, 8f)))
    }
    val xs = if (grid == "micro") (0..10).map { it / 10f } else listOf(0f, 0.5f, 1f)
    xs.forEach { fx ->
        drawLine(J.line.copy(alpha = 0.22f), Offset(size.width * fx, 0f), Offset(size.width * fx, size.height), 1f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f, 6f)))
    }
    if (grid == "micro") {
        listOf(0f, 0.5f, 1f).forEach { fy -> xs.forEach { fx ->
            drawCircle(J.cyan.copy(alpha = 0.35f), 1.5f, Offset(size.width * fx, size.height * (1f - fy)))
        } }
    }
}

/** Pure arithmetic behind the charts' opt-in titles, axes, legends and tap values (#2807). */
object Charts {
    private val HOUR = Regex("""^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}""")
    private val DAY = Regex("""^\d{4}-\d{2}-\d{2}$""")

    fun withUnit(v: Double, unit: String?): String = fmt(v) + if (unit.isNullOrBlank()) "" else " $unit"

    /** A date or hour as short as an axis needs: 2026-11-03 → 11-03, 2026-11-03T14:00:00Z → 14:00. */
    fun short(label: String): String = when {
        HOUR.containsMatchIn(label) -> label.substring(11, 16)
        DAY.matches(label) -> label.substring(5)
        else -> label
    }

    /** First, middle and last labels, so the x axis never crowds a cover screen. */
    fun ticks(labels: List<String>): List<String> = (if (labels.size <= 2) labels else listOf(labels.first(), labels[labels.size / 2], labels.last())).map(::short)

    /** The value under [x] in a chart [width] wide with [n] values: bars share the width evenly, a line's points sit at i·width/(n−1). */
    fun indexAt(x: Float, width: Float, n: Int, bars: Boolean): Int {
        if (n <= 1 || width <= 0f) return 0
        val i = if (bars) (x / width * n).toInt() else Math.round(x / width * (n - 1))
        return i.coerceIn(0, n - 1)
    }

    fun tip(label: String?, value: Double, unit: String?): String = (label?.takeIf { it.isNotBlank() }?.let { "$it: " } ?: "") + withUnit(value, unit)
}

@Composable
internal fun ChartTitle(title: String, color: Color? = null) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        color?.let { Box(Modifier.size(9.dp).clip(RoundedCornerShape(3.dp)).background(it)); Spacer(Modifier.width(6.dp)) }
        Text(title.uppercase(), color = J.muted, fontFamily = Mono, fontSize = 11.sp, letterSpacing = 0.6.sp, fontWeight = FontWeight.SemiBold)
    }
}

/** A colour swatch per series with its name, so a chart says what each colour is. */
@Composable
fun Legend(items: List<Pair<String, Color>>, modifier: Modifier = Modifier) {
    Row(modifier, horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
        items.forEach { (name, c) ->
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(10.dp).clip(RoundedCornerShape(3.dp)).background(c))
                Spacer(Modifier.width(5.dp))
                Text(name, color = J.muted, fontSize = 12.sp)
            }
        }
    }
}

@Composable
internal fun ChartTip(text: String?, hint: String) {
    Text(text ?: hint, color = if (text != null) J.text else J.dim, fontFamily = Mono, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis,
        modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite })
}

@Composable
internal fun XTicks(labels: List<String>) {
    val ticks = Charts.ticks(labels)
    if (ticks.size < 2) return
    Row(Modifier.fillMaxWidth()) {
        ticks.forEachIndexed { i, t ->
            if (i > 0) Spacer(Modifier.weight(1f))
            Text(t, color = J.dim, fontFamily = Mono, fontSize = 10.sp)
        }
    }
}

/**
 * Bars per day (or hour, or week). #2807, all optional: [title], [yLabel] (the y axis, with its unit), [unit] (after each value),
 * [legend] (the series name, in its colour). With any of them the chart gets a y axis, three x labels and a tap that shows the bar's value;
 * without them it is the chart it always was.
 */
@Composable
fun BarChart(values: List<Double>, labels: List<String> = emptyList(), color: Color = J.cyan, height: Int? = null,
             title: String? = null, yLabel: String? = null, unit: String? = null, legend: String? = null) {
    if (values.isEmpty()) { Muted("No data in this range."); return }
    val prefs = LocalChartPrefs.current
    val stretch = LocalPanelStretch.current
    val plotH = ChartPrefs.plot(prefs, height, stretch)
    ChartSeen()
    val max = (values.maxOrNull() ?: 0.0).coerceAtLeast(1.0)
    if (title != null || yLabel != null || unit != null || legend != null) { FramedBars(values, labels, color, plotH, max, title, yLabel, unit, legend, prefs.grid); return }
    Column {
        Row(Modifier.fillMaxWidth()) {
            Text(fmt(max), color = J.dim, fontFamily = Mono, fontSize = 10.sp)
            Spacer(Modifier.weight(1f))
            Text("total " + fmt(values.sum()), color = J.dim, fontFamily = Mono, fontSize = 10.sp)
        }
        val grow = remember(values) { Animatable(0f) }
        LaunchedEffect(values) { grow.animateTo(1f, tween(1000, easing = FastOutSlowInEasing)) }
        Canvas(Modifier.fillMaxWidth().height(plotH.dp)) {
            chartMicroGrid(prefs.grid)
            val gap = if (values.size > 60) 1f else 4f
            val w = (size.width - gap * (values.size - 1)) / values.size
            values.forEachIndexed { i, v ->
                val stagger = ((grow.value * 1.5f) - i.toFloat() / values.size * 0.5f).coerceIn(0f, 1f)
                val h = (v / max * size.height).toFloat().coerceAtLeast(if (v > 0) 2f else 0f) * stagger
                if (h <= 0f) return@forEachIndexed
                val x = i * (w + gap)
                drawRoundRect(Brush.verticalGradient(listOf(color, color.copy(alpha = 0.18f)), size.height - h, size.height), Offset(x, size.height - h), Size(w, h), CornerRadius(3f, 3f))
                drawRect(color.copy(alpha = 0.35f), Offset(x - 1f, size.height - h - 3f), Size(w + 2f, 6f))
                drawRect(Color.White.copy(alpha = 0.8f), Offset(x, size.height - h), Size(w, 1.5f))
            }
        }
        if (labels.size >= 2) Row(Modifier.fillMaxWidth()) {
            Text(labels.first(), color = J.dim, fontFamily = Mono, fontSize = 10.sp)
            Spacer(Modifier.weight(1f))
            Text(labels.last(), color = J.dim, fontFamily = Mono, fontSize = 10.sp)
        }
    }
}

@Composable
private fun FramedBars(values: List<Double>, labels: List<String>, color: Color, height: Int, max: Double, title: String?, yLabel: String?, unit: String?, legend: String?, grid: String) {
    var sel by remember(values) { mutableStateOf<Int?>(null) }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        title?.let { ChartTitle(it) }
        yLabel?.let { Text("↑ $it", color = J.muted, fontFamily = Mono, fontSize = 10.sp) }
        ChartTip(sel?.let { Charts.tip(labels.getOrNull(it), values[it], unit) }, "Tap a bar for its value")
        Row {
            Column(Modifier.height(height.dp).widthIn(min = 28.dp).padding(end = 4.dp), horizontalAlignment = Alignment.End) {
                Text(fmt(max), color = J.dim, fontFamily = Mono, fontSize = 10.sp)
                Spacer(Modifier.weight(1f))
                Text(fmt(max / 2), color = J.dim, fontFamily = Mono, fontSize = 10.sp)
                Spacer(Modifier.weight(1f))
                Text("0", color = J.dim, fontFamily = Mono, fontSize = 10.sp)
            }
            Canvas(Modifier.weight(1f).height(height.dp).pointerInput(values) { detectTapGestures { o -> sel = Charts.indexAt(o.x, size.width.toFloat(), values.size, true) } }) {
                chartMicroGrid(grid)
                val gap = if (values.size > 60) 1f else 4f
                val w = (size.width - gap * (values.size - 1)) / values.size
                values.forEachIndexed { i, v ->
                    val h = (v / max * size.height).toFloat().coerceAtLeast(if (v > 0) 2f else 0f)
                    val x = i * (w + gap)
                    if (i == sel) drawRect(Color.White.copy(alpha = 0.08f), Offset(x - gap / 2, 0f), Size(w + gap, size.height))
                    if (h > 0f) drawRoundRect(Brush.verticalGradient(listOf(color, color.copy(alpha = if (sel == null || i == sel) 0.25f else 0.1f)), size.height - h, size.height), Offset(x, size.height - h), Size(w, h), CornerRadius(3f, 3f))
                }
            }
        }
        Row { Spacer(Modifier.width(32.dp)); Column(Modifier.weight(1f)) { XTicks(labels) } }
        legend?.let { Legend(listOf("$it · ${Charts.withUnit(values.sum(), unit)} in all" to color)) }
    }
}

/**
 * A small line. #2807, all optional: [title] (shown with the line's colour), [unit], [labels] (one per value: first and last show under it,
 * a tap names the day), [legend]. With any of them a tap shows that point's value; without them it is the bare line it always was.
 */
@Composable
fun Sparkline(values: List<Double>, color: Color = J.cyan, modifier: Modifier = Modifier,
              title: String? = null, unit: String? = null, labels: List<String> = emptyList(), legend: String? = null) {
    val prefs = LocalChartPrefs.current
    if (title != null || unit != null || labels.isNotEmpty() || legend != null) { FramedSpark(values, color, modifier, title, unit, labels, legend, prefs); return }
    val draw = remember(values) { Animatable(0f) }
    LaunchedEffect(values) { draw.animateTo(1f, tween(1100, easing = FastOutSlowInEasing)) }
    Canvas(modifier.height(30.dp).fillMaxWidth()) {
        if (values.size < 2) return@Canvas
        val max = (values.maxOrNull() ?: 0.0).coerceAtLeast(1.0)
        val step = size.width / (values.size - 1)
        val points = values.mapIndexed { i, v -> Offset(i * step, (size.height - 3f - v / max * (size.height - 6f)).toFloat()) }
        val line = Path().apply { points.forEachIndexed { i, p -> if (i == 0) moveTo(p.x, p.y) else lineTo(p.x, p.y) } }
        val area = Path().apply { addPath(line); lineTo(size.width, size.height); lineTo(0f, size.height); close() }
        clipRect(right = size.width * draw.value) {
            drawPath(area, Brush.verticalGradient(listOf(color.copy(alpha = 0.30f), Color.Transparent)))
            drawPath(line, color.copy(alpha = 0.3f), style = Stroke(width = 7f, cap = StrokeCap.Round))
            drawPath(line, color, style = Stroke(width = 2.5f, cap = StrokeCap.Round))
        }
        if (draw.value >= 1f) { drawCircle(color.copy(alpha = 0.3f), 7f, points.last()); drawCircle(color, 3.5f, points.last()) }
    }
}

@Composable
private fun FramedSpark(values: List<Double>, color: Color, modifier: Modifier, title: String?, unit: String?, labels: List<String>, legend: String?, prefs: ChartPrefs.Prefs) {
    var sel by remember(values) { mutableStateOf<Int?>(null) }
    val max = (values.maxOrNull() ?: 0.0).coerceAtLeast(1.0)
    ChartSeen()
    Column(modifier, verticalArrangement = Arrangement.spacedBy(3.dp)) {
        title?.let { ChartTitle(it, color) }
        ChartTip(sel?.let { Charts.tip(labels.getOrNull(it), values[it], unit) }, "0–${Charts.withUnit(max, unit)} · tap for a day's value")
        Canvas(Modifier.fillMaxWidth().height(ChartPrefs.scaled(48, LocalPanelStretch.current).dp).pointerInput(values) { detectTapGestures { o -> sel = Charts.indexAt(o.x, size.width.toFloat(), values.size, false) } }) {
            if (values.size < 2) return@Canvas
            chartMicroGrid(prefs.grid)
            val step = size.width / (values.size - 1)
            val points = values.mapIndexed { i, v -> Offset(i * step, (size.height - 3f - v / max * (size.height - 6f)).toFloat()) }
            val line = Path().apply { points.forEachIndexed { i, p -> if (i == 0) moveTo(p.x, p.y) else lineTo(p.x, p.y) } }
            if (prefs.fill) {
                val area = Path().apply { addPath(line); lineTo(size.width, size.height); lineTo(0f, size.height); close() }
                drawPath(area, Brush.verticalGradient(listOf(color.copy(alpha = 0.30f), Color.Transparent)))
            }
            drawPath(line, color, style = Stroke(width = 2.5f, cap = StrokeCap.Round))
            sel?.let { i ->
                drawLine(Color.White.copy(alpha = 0.5f), Offset(points[i].x, 0f), Offset(points[i].x, size.height), 1f, pathEffect = PathEffect.dashPathEffect(floatArrayOf(4f, 4f)))
                drawCircle(color, 5f, points[i])
            }
        }
        XTicks(labels)
        legend?.let { Legend(listOf((if (unit.isNullOrBlank()) it else "$it ($unit)") to color)) }
    }
}

/** One row of an inline drill-down (#2807): a lead link (#number or branch), its title, a detail, and an optional second link. */
data class DrillRow(val lead: String, val title: String, val meta: String, val url: String?, val extra: Pair<String, String>? = null)

/** What a tapped number, bar or board column opens under itself: its first rows and the GitHub links for the rest. */
data class Drill(val key: String, val title: String, val rows: List<DrillRow>, val links: List<Pair<String, String>>, val empty: String, val more: String? = null)

/** The one inline expander every drill-down uses: shown under its trigger, closed by its × or a second tap on the trigger. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun DrillBody(d: Drill?, close: () -> Unit) {
    if (d == null) return
    val uri = LocalUriHandler.current
    Column(
        Modifier.fillMaxWidth().clip(RoundedCornerShape(12.dp)).background(J.cyan.copy(alpha = 0.05f)).border(1.dp, J.cyan.copy(alpha = 0.4f), RoundedCornerShape(12.dp))
            .padding(start = 12.dp, end = 4.dp, bottom = 8.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(d.title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            IconButton(close, Modifier.size(48.dp)) { Text("×", color = J.muted, fontSize = 20.sp) }
        }
        if (d.rows.isEmpty()) Muted(d.empty)
        d.rows.forEach { r ->
            Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).let { m -> r.url?.let { u -> m.clickable { runCatching { uri.openUri(u) } } } ?: m }, verticalAlignment = Alignment.CenterVertically) {
                Text(r.lead, color = J.cyan, fontFamily = Mono, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 150.dp))
                Spacer(Modifier.width(8.dp))
                Column(Modifier.weight(1f).padding(vertical = 4.dp)) {
                    if (r.title.isNotBlank()) Text(r.title, fontSize = 13.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(r.meta, fontSize = 11.sp, color = J.muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                r.extra?.let { (label, u) -> TextButton({ runCatching { uri.openUri(u) } }, Modifier.heightIn(min = 48.dp)) { Text(label, color = J.cyan, fontSize = 12.sp) } }
            }
        }
        d.more?.let { Muted(it) }
        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            d.links.forEach { (label, u) -> TextButton({ runCatching { uri.openUri(u) } }, Modifier.heightIn(min = 48.dp)) { Text("$label ↗", color = J.cyan, fontSize = 13.sp) } }
        }
    }
}

@Composable
fun Ring(percent: Double?, label: String, size: Int = 84) = Reactor(percent, label, size.dp)

@Composable
fun Dot(color: Color) = GlowDot(color, pulse = color == J.pink)

/**
 * A ranked list with proportional bars. #2807, all optional: [yLabel] and [unit] head the rows and values, [legend] names the bars in
 * their colour, [onRow] makes each row tappable ([open] is the tapped one) and [footer] shows under the rows, for its drill-down.
 */
@Composable
fun TopList(title: String, rows: List<Pair<String, Double>>, limit: Int = 8,
            yLabel: String? = null, unit: String? = null, legend: String? = null, open: String? = null, onRow: ((String) -> Unit)? = null, id: String,
            animateKey: Any? = null, footer: @Composable ColumnScope.() -> Unit = {}, format: (Double) -> String = { fmt(it) }) {
    if (rows.isEmpty()) return
    Panel(title, id = id) {
        val max = rows.maxOf { it.second }.coerceAtLeast(1.0)
        if (yLabel != null || unit != null) Row {
            Text((yLabel ?: "").uppercase(), color = J.muted, fontFamily = Mono, fontSize = 10.sp, modifier = Modifier.weight(1f))
            Text((unit ?: "").uppercase(), color = J.muted, fontFamily = Mono, fontSize = 10.sp)
        }
        rows.take(limit).forEach { (label, value) ->
            val on = onRow != null && open == label
            Column(
                Modifier.let { m -> onRow?.let { m.clip(RoundedCornerShape(8.dp)).heightIn(min = 48.dp).clickable(onClickLabel = if (on) "Collapse $label" else "Open $label") { it(label) } } ?: m }
                    .let { if (on) it.background(J.cyan.copy(alpha = 0.08f)).border(1.dp, J.cyan.copy(alpha = 0.6f), RoundedCornerShape(8.dp)).padding(horizontal = 6.dp) else it },
                verticalArrangement = Arrangement.Center
            ) {
                Row {
                    Text(label.ifBlank { "(none)" } + if (onRow == null) "" else if (on) " ▾" else " ▸", fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                    val shown = format(value)
                    if (animateKey != null) CountUp(shown, animateKey) { Text(it, fontFamily = Mono, fontSize = 13.sp, color = J.muted) }
                    else Text(shown, fontFamily = Mono, fontSize = 13.sp, color = J.muted)
                }
                GlowBar((value / max).toFloat())
            }
        }
        if (rows.size > limit) Muted("+${rows.size - limit} more")
        legend?.let { Legend(listOf("$it · ${Charts.withUnit(rows.sumOf { r -> r.second }, unit)} in all" to J.cyan)) }
        footer()
    }
}

@Composable
fun KeyRow(label: String, value: String, color: Color = J.text, url: String? = null, modifier: Modifier = Modifier) {
    val uri = LocalUriHandler.current
    Row(modifier.fillMaxWidth().let { if (url != null) it.clickable { runCatching { uri.openUri(url) } } else it }, verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 13.sp, color = if (url != null) J.cyan else J.text, modifier = Modifier.weight(1f), maxLines = 2, overflow = TextOverflow.Ellipsis)
        Spacer(Modifier.width(8.dp))
        Text(value, fontSize = 13.sp, fontFamily = Mono, color = color, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.widthIn(max = 190.dp))
    }
}

@Composable
fun StatusRow(level: String?, title: String, detail: String? = null, url: String? = null, modifier: Modifier = Modifier, onClick: (() -> Unit)? = null) {
    val uri = LocalUriHandler.current
    Row(modifier.fillMaxWidth().let { if (onClick != null) it.clickable(onClick = onClick) else if (url != null) it.clickable { runCatching { uri.openUri(url) } } else it }, verticalAlignment = Alignment.Top) {
        Box(Modifier.padding(top = 4.dp)) { Dot(J.level(level)) }
        Spacer(Modifier.width(8.dp))
        Column(Modifier.weight(1f)) {
            Text(title, fontSize = 14.sp, color = if (url != null) J.cyan else J.text)
            if (!detail.isNullOrBlank()) Text(detail, fontSize = 12.sp, color = J.muted)
        }
    }
}

/** Weekday × hour grid of visits. */
@Composable
fun Heatmap(grid: List<List<Double>>, peak: String?, title: String = "When people come", id: String, modifier: Modifier = Modifier) {
    if (grid.isEmpty()) return
    val max = grid.flatten().maxOrNull()?.coerceAtLeast(1.0) ?: 1.0
    val days = listOf("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
    Panel(title, modifier = modifier, id = id, plate = true) {
        val scale = Layouts.plateScale(LocalPanelStretch.current)
        Enlarged(scale) {
            Column {
                grid.forEachIndexed { d, row ->
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Text(days.getOrElse(d) { "" }, fontFamily = Mono, fontSize = if (scale > 1) 11.sp else 9.sp, color = J.dim, modifier = Modifier.width(if (scale > 1) 38.dp else 30.dp))
                        row.forEach { v ->
                            Box(Modifier.weight(1f).height(13.dp * scale).padding(1.dp).clip(RoundedCornerShape(2.dp)).background(J.cyan.copy(alpha = (0.06 + 0.94 * v / max).toFloat())))
                        }
                    }
                }
            }
        }
        if (!peak.isNullOrBlank()) Muted("Peak: $peak (Bogotá time)")
    }
}

@Composable
fun ActionButton(label: String, running: Boolean, modifier: Modifier = Modifier, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick,
        enabled = !running,
        modifier = modifier.tilt(5f).heightIn(min = 48.dp).semantics {
            contentDescription = if (running) "$label, in progress" else label
        },
        shape = RoundedCornerShape(10.dp),
        border = BorderStroke(1.dp, Brush.linearGradient(listOf(J.cyan.copy(alpha = 0.8f), J.line))),
        colors = ButtonDefaults.outlinedButtonColors(containerColor = J.cyan.copy(alpha = 0.08f), contentColor = J.text)
    ) {
        Text(if (running) "$label…" else label, fontFamily = Mono, fontSize = 12.sp)
    }
}

@Composable
fun Needs(x: JsonObject?, modifier: Modifier = Modifier) {
    val needs = (x?.get("needs") as? kotlinx.serialization.json.JsonArray)?.map { it.text() } ?: emptyList()
    Column(modifier) {
        if (x?.prim("ok")?.content == "false") Text("Down: " + (x.str("error") ?: "failed"), color = J.pink, fontSize = 12.sp)
        needs.forEach { Text("Needs: $it", color = J.amber, fontSize = 12.sp) }
    }
}

@Composable
fun Title(text: String, modifier: Modifier = Modifier) = Text(text, style = MaterialTheme.typography.titleMedium, modifier = modifier.padding(horizontal = 16.dp, vertical = 8.dp))
