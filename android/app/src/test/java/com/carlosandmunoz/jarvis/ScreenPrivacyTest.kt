package com.carlosandmunoz.jarvis

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ScreenPrivacyTest {
	@Test
	fun lockedBlanksRecentsWithoutFlagSecureSemantics() {
		assertFalse(ScreenPrivacy.recentsScreenshotEnabled(sensitive = true))
		assertTrue(ScreenPrivacy.recentsScreenshotEnabled(sensitive = false))
	}
}
