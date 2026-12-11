package com.carlosandmunoz.jarvis

import com.carlosandmunoz.jarvis.data.Api
import com.carlosandmunoz.jarvis.data.Auth
import com.carlosandmunoz.jarvis.data.AuthVault
import com.carlosandmunoz.jarvis.data.num
import okhttp3.OkHttpClient
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** Disk parse for kept snapshot answers (#4535 / #4537 File ctor). */
class ApiSavedTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun api(dir: File = tmp.newFolder("jarvis")) =
        Api(dir, OkHttpClient(), Auth(OkHttpClient(), object : AuthVault {
            override fun get(name: String) = null
            override fun put(name: String, value: String?) {}
        }, apiKey = "unit"))

    @Test fun saved_missingFile_returnsNull() {
        assertNull(api().saved("snapshot", 7))
    }

    @Test fun saved_validJson_returnsObjectAndMtime() {
        val dir = tmp.newFolder("jarvis-ok")
        val f = File(dir, "snapshot-7.json")
        f.writeText("""{"ok":true,"days":7}""")
        val at = f.lastModified()
        val saved = api(dir).saved("snapshot", 7)
        assertNotNull(saved)
        assertEquals(7.0, saved!!.json.num("days"))
        assertEquals(at, saved.at)
    }

    @Test fun saved_corruptJson_returnsNull() {
        val dir = tmp.newFolder("jarvis-bad")
        File(dir, "snapshot-7.json").writeText("{not-json")
        assertNull(api(dir).saved("snapshot", 7))
    }
}
