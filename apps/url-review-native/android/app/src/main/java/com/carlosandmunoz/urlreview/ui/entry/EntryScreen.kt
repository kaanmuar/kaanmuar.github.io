package com.carlosandmunoz.urlreview.ui.entry

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.carlosandmunoz.urlreview.R
import com.carlosandmunoz.urlreview.data.ReviewApi
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Approved Split-Horizon Entry — full-bleed proposed art + overlay hits/motion (#5092). */
private val SoftCyan = Color(0xFF22E5FF)
private val SoftMint = Color(0xFF28F5B2)
private val SoftText = Color(0xFFF2F7FF)
private val SoftBg = Color(0xFF000000)

private enum class StandbyPick { Pyramids, Shield }

private val FlawChips = listOf(
    "Speed Trap" to 48f,
    "SEO Leaks" to 210f,
    "Trust Gaps" to 365f,
    "UX Friction" to 520f,
)

private const val DesignW = 720f
private const val DesignH = 1280f

@Composable
fun EntryScreen(
    onRun: (String) -> Unit,
    onOpenAccount: (() -> Unit)? = null,
) {
    var url by rememberSaveable { mutableStateOf("https://") }
    var selectedChip by rememberSaveable { mutableStateOf<String?>("Speed Trap") }
    var standby by rememberSaveable { mutableStateOf(StandbyPick.Pyramids) }
    var isRunning by rememberSaveable { mutableStateOf(false) }
    var urlFocused by remember { mutableStateOf(false) }
    var chipFlash by remember { mutableStateOf<String?>(null) }
    var standbyPulse by remember { mutableStateOf(false) }
    var ctaSweep by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val focusRequester = remember { FocusRequester() }
    val density = LocalDensity.current
    val ctx = LocalContext.current
    val reduceMotion = remember {
        android.provider.Settings.Global.getFloat(
            ctx.contentResolver,
            android.provider.Settings.Global.ANIMATOR_DURATION_SCALE,
            1f,
        ) == 0f
    }
    val hasSpecimen = url.trim().length > "https://".length && url.trim() != "https://"
    val showTyped = urlFocused || hasSpecimen

    val infinite = rememberInfiniteTransition(label = "horizon")
    val pulse by infinite.animateFloat(
        initialValue = 0.04f,
        targetValue = if (reduceMotion) 0.04f else 0.12f,
        animationSpec = infiniteRepeatable(
            tween(1400, easing = LinearEasing),
            RepeatMode.Reverse,
        ),
        label = "pulse",
    )
    val scanProgress by animateFloatAsState(
        targetValue = if (isRunning && !reduceMotion) 1f else 0f,
        animationSpec = tween(if (isRunning) 1800 else 0, easing = LinearEasing),
        label = "scan",
    )

    LaunchedEffect(isRunning) {
        if (!isRunning || reduceMotion) {
            ctaSweep = false
            return@LaunchedEffect
        }
        ctaSweep = true
        delay(280)
        ctaSweep = false
    }

    LaunchedEffect(Unit) {
        delay(350)
        focusRequester.requestFocus()
    }

    BoxWithConstraints(
        modifier = Modifier
            .fillMaxSize()
            .background(SoftBg),
    ) {
        val sx = constraints.maxWidth / DesignW
        val sy = constraints.maxHeight / DesignH
        fun px(v: Float) = with(density) { (v * sx).toDp() }
        fun py(v: Float) = with(density) { (v * sy).toDp() }

        Image(
            painter = painterResource(R.drawable.entry_split_horizon_full),
            contentDescription = "Split-Horizon Workbench",
            contentScale = ContentScale.FillBounds,
            modifier = Modifier.fillMaxSize(),
        )

        Box(
            Modifier
                .fillMaxSize()
                .background(
                    Brush.radialGradient(
                        colors = listOf(SoftCyan.copy(alpha = pulse), Color.Transparent),
                        center = Offset(constraints.maxWidth / 2f, constraints.maxHeight * 0.43f),
                        radius = constraints.maxWidth * 0.42f,
                    ),
                ),
        )

        if (standbyPulse && !reduceMotion) {
            Box(
                Modifier
                    .align(Alignment.TopCenter)
                    .offset(y = py(220f))
                    .size(px(180f))
                    .background(
                        Brush.radialGradient(
                            listOf(SoftCyan.copy(alpha = 0.28f), Color.Transparent),
                        ),
                        CircleShape,
                    ),
            )
        }

        if (isRunning) {
            val scanTop = 420f + (740f - 420f) * scanProgress
            Box(
                Modifier
                    .offset(y = py(scanTop))
                    .fillMaxWidth()
                    .height(3.dp)
                    .background(
                        Brush.horizontalGradient(
                            listOf(Color.Transparent, SoftMint, SoftCyan, Color.Transparent),
                        ),
                    ),
            )
            Box(
                Modifier
                    .fillMaxSize()
                    .background(SoftCyan.copy(alpha = 0.06f)),
            )
        }

        if (ctaSweep && !reduceMotion) {
            Box(
                Modifier
                    .offset(x = px(48f), y = py(1060f))
                    .width(px(624f))
                    .height(py(80f))
                    .clip(RoundedCornerShape(12.dp))
                    .background(
                        Brush.horizontalGradient(
                            listOf(Color.Transparent, Color.White.copy(alpha = 0.28f), Color.Transparent),
                        ),
                    ),
            )
        }

        Hit(px(520f), py(48f), px(160f), py(36f)) { onOpenAccount?.invoke() }
        Hit(px(210f), py(175f), px(120f), py(48f)) {
            standby = StandbyPick.Pyramids
            if (!reduceMotion) {
                standbyPulse = true
                scope.launch {
                    delay(420)
                    standbyPulse = false
                }
            }
        }
        Hit(px(340f), py(175f), px(100f), py(48f)) {
            standby = StandbyPick.Shield
            if (!reduceMotion) {
                standbyPulse = true
                scope.launch {
                    delay(420)
                    standbyPulse = false
                }
            }
        }

        Box(
            Modifier
                .offset(x = px(48f), y = py(860f))
                .width(px(624f))
                .height(py(64f))
                .then(
                    if (showTyped && hasSpecimen) {
                        Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(SoftBg.copy(alpha = 0.92f))
                            .border(1.dp, SoftCyan.copy(alpha = 0.55f), RoundedCornerShape(10.dp))
                    } else if (urlFocused) {
                        Modifier.border(1.5.dp, SoftCyan.copy(alpha = 0.45f), RoundedCornerShape(10.dp))
                    } else {
                        Modifier
                    },
                )
                .padding(horizontal = 12.dp),
            contentAlignment = Alignment.CenterStart,
        ) {
            BasicTextField(
                value = url,
                onValueChange = { url = it },
                singleLine = true,
                cursorBrush = SolidColor(SoftCyan),
                textStyle = TextStyle(
                    color = if (showTyped && hasSpecimen) SoftText else Color.Transparent,
                    fontSize = (18f * minOf(sx, sy)).sp,
                    fontFamily = FontFamily.Monospace,
                ),
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Uri,
                    imeAction = ImeAction.Go,
                ),
                modifier = Modifier
                    .fillMaxWidth()
                    .focusRequester(focusRequester)
                    .onFocusChanged { urlFocused = it.isFocused },
            )
        }

        FlawChips.forEach { (chip, x) ->
            Hit(px(x), py(970f), px(150f), py(56f)) {
                selectedChip = if (selectedChip == chip) null else chip
                if (!reduceMotion) {
                    chipFlash = chip
                    scope.launch {
                        delay(180)
                        if (chipFlash == chip) chipFlash = null
                    }
                }
            }
            if (chipFlash == chip && !reduceMotion) {
                Box(
                    Modifier
                        .offset(x = px(x), y = py(970f))
                        .width(px(150f))
                        .height(py(56f))
                        .clip(RoundedCornerShape(50))
                        .background(SoftMint.copy(alpha = 0.35f)),
                )
            }
        }

        Hit(px(48f), py(1060f), px(624f), py(80f)) {
            val trimmed = url.trim()
            if (!hasSpecimen || isRunning) {
                focusRequester.requestFocus()
                return@Hit
            }
            scope.launch {
                isRunning = true
                val proceed = try {
                    ReviewApi.previewUrl(trimmed)
                    true
                } catch (_: Exception) {
                    ReviewApi.USE_MOCK
                }
                delay(if (reduceMotion) 200 else 900)
                isRunning = false
                if (proceed) onRun(trimmed)
            }
        }
    }
}

@Composable
private fun Hit(
    x: androidx.compose.ui.unit.Dp,
    y: androidx.compose.ui.unit.Dp,
    w: androidx.compose.ui.unit.Dp,
    h: androidx.compose.ui.unit.Dp,
    onClick: () -> Unit,
) {
    Box(
        Modifier
            .offset(x = x, y = y)
            .size(width = w, height = h)
            .clickable(
                indication = null,
                interactionSource = remember { MutableInteractionSource() },
                onClick = onClick,
            ),
    )
}
