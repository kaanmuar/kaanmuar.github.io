package com.carlosandmunoz.jarvis

import android.net.Uri
import com.carlosandmunoz.jarvis.home.Home

/** Tab ids from pushes, widgets, and jarvis://open (#3208 / #4537). */
object DeepLink {
    fun tab(extraTab: String?, data: Uri?): String? =
        tab(extraTab, data?.scheme, data?.lastPathSegment)

    /** Pure form for JVM tests: [scheme]/null means no URI. */
    fun tab(extraTab: String?, scheme: String?, lastPathSegment: String?): String? {
        val raw = extraTab
            ?: if (scheme == "jarvis") lastPathSegment
            else scheme?.let { "overview" }
        return raw?.let { Home.route(it) }
    }
}
