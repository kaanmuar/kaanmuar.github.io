package com.carlosandmunoz.jarvis

import com.carlosandmunoz.jarvis.data.Auth
import com.carlosandmunoz.jarvis.data.AuthVault
import kotlinx.coroutines.runBlocking
import okhttp3.OkHttpClient
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test

/** Identity Toolkit Auth over MockWebServer (#4537). */
class AuthTest {
    private lateinit var server: MockWebServer
    private lateinit var vault: FakeVault
    private lateinit var auth: Auth

    @Before fun setUp() {
        server = MockWebServer().also { it.start() }
        vault = FakeVault()
        val http = OkHttpClient.Builder().addInterceptor { chain ->
            val req = chain.request()
            val host = req.url.host
            val next = if (host == "identitytoolkit.googleapis.com" || host == "securetoken.googleapis.com") {
                req.newBuilder().url(
                    req.url.newBuilder().scheme("http").host(server.hostName).port(server.port).build()
                ).build()
            } else req
            chain.proceed(next)
        }.build()
        auth = Auth(http, vault, apiKey = "unit-test-key")
    }

    @After fun tearDown() = server.shutdown()

    @Test fun signIn_blankApiKey_throwsMissingKey() = runBlocking {
        val blank = Auth(OkHttpClient(), vault, apiKey = "")
        try {
            blank.signIn("a@b.c", "x")
            fail("expected AuthError")
        } catch (e: Auth.AuthError) {
            assertEquals(Auth.MISSING_KEY, e.message)
        }
    }

    @Test fun signIn_password_returnsDoneAndStoresRefresh() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"idToken":"id","refreshToken":"ref","expiresIn":"3600"}"""))
        assertEquals(Auth.Step.Done, auth.signIn("owner@example.com", "secret"))
        assertEquals("owner@example.com", vault.get("email"))
        assertEquals("ref", vault.get("refresh"))
        assertTrue(auth.signedIn)
    }

    @Test fun signIn_password_returnsNeedsCodeWhenTotpEnrolled() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"mfaPendingCredential":"pend","mfaInfo":[{"mfaEnrollmentId":"enr","displayName":"App","totpInfo":{}}]}"""))
        val step = auth.signIn("owner@example.com", "secret")
        assertTrue(step is Auth.Step.NeedsCode)
        val needs = step as Auth.Step.NeedsCode
        assertEquals("pend", needs.pending)
        assertEquals("enr", needs.enrollmentId)
        assertEquals("owner@example.com", vault.get("email"))
        assertEquals(null, vault.get("refresh"))
    }

    @Test fun signIn_invalidPassword_mapsToWrongEmailOrPassword() = runBlocking {
        server.enqueue(MockResponse().setResponseCode(400).setBody("""{"error":{"message":"INVALID_PASSWORD"}}"""))
        try {
            auth.signIn("owner@example.com", "nope")
            fail("expected AuthError")
        } catch (e: Auth.AuthError) {
            assertEquals("Wrong email or password.", e.message)
        }
    }

    @Test fun finishWithCode_validTotp_storesTokens() = runBlocking {
        server.enqueue(MockResponse().setBody("""{"idToken":"id2","refreshToken":"ref2"}"""))
        vault.put("email", "owner@example.com")
        auth.finishWithCode(Auth.Step.NeedsCode("pend", "enr", "App"), "123456")
        assertEquals("ref2", vault.get("refresh"))
        assertTrue(auth.signedIn)
    }

    private class FakeVault : AuthVault {
        private val map = mutableMapOf<String, String>()
        override fun get(name: String) = map[name]
        override fun put(name: String, value: String?) {
            if (value == null) map.remove(name) else map[name] = value
        }
    }
}
