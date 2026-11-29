package com.carlosandmunoz.jarvis

import com.carlosandmunoz.jarvis.home.Home
import com.carlosandmunoz.jarvis.ui.CHIPS
import org.junit.Assert.assertEquals
import org.junit.Test

/** Deep-link tab ids from pushes, widgets, and jarvis://open (#3208). MainActivity.tabOf applies Home.route (#4537). */
class HomeRouteTest {
    @Test fun everyChipGetsProductsPrefix() {
        for ((key, _) in CHIPS) assertEquals("products:$key", Home.route(key))
    }

    @Test fun mainTabsAndSubpagesStayBare() {
        for (tab in listOf("overview", "products", "business", "traffic", "systems", "settings", "ask")) {
            assertEquals(tab, Home.route(tab))
        }
    }

    @Test fun alreadyPrefixedChipRoutesPassThrough() {
        for ((key, _) in CHIPS) assertEquals("products:$key", Home.route("products:$key"))
        assertEquals("products:unknown-chip", Home.route("products:unknown-chip"))
    }

    @Test fun chipMatchIsExactAndCaseSensitive() {
        assertEquals("products:geo", Home.route("geo"))
        assertEquals("Geo", Home.route("Geo"))
        assertEquals("GEO", Home.route("GEO"))
        assertEquals("products:cv", Home.route("cv"))
        assertEquals("Cv", Home.route("Cv"))
    }

    @Test fun nonChipNamesUsedInUiPassThrough() {
        assertEquals("business", Home.route("business"))
        assertEquals("overview", Home.route("overview"))
        assertEquals("systems", Home.route("systems"))
        assertEquals("overview:extra", Home.route("overview:extra"))
        assertEquals("", Home.route(""))
    }
}