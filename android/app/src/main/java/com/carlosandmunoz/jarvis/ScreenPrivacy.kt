package com.carlosandmunoz.jarvis

import android.app.Activity
import android.os.Build
import android.view.WindowManager

/**
 * Keeps sensitive Jarvis screens out of Recents without blocking the screenshot gesture (#5377).
 *
 * #4528/#4545 used [WindowManager.LayoutParams.FLAG_SECURE], which also shows the system toast
 * "esta aplicación no permite tomar capturas de pantalla". On API 33+ [Activity.setRecentsScreenshotEnabled]
 * blanks the task thumbnail only; we always clear FLAG_SECURE so Environments and the rest can be captured.
 */
object ScreenPrivacy {
	/** When [sensitive] is true, Recents should not show a live thumbnail (API 33+). */
	fun recentsScreenshotEnabled(sensitive: Boolean): Boolean = !sensitive

	fun apply(activity: Activity, sensitive: Boolean) {
		activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
		if (Build.VERSION.SDK_INT >= 33) {
			activity.setRecentsScreenshotEnabled(recentsScreenshotEnabled(sensitive))
		}
	}
}
