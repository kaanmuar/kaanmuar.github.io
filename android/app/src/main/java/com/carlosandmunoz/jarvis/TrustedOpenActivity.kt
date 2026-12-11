package com.carlosandmunoz.jarvis

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import com.carlosandmunoz.jarvis.home.Home
import com.carlosandmunoz.jarvis.push.Push

/**
 * Non-exported entry for shortcut/widget actions (#4527).
 * Foreign apps cannot start this activity, so [Home.EXTRA_ACTION] is only trusted when set here.
 * It hands the tab to [MainActivity] and parks the action on [JarvisApp] for one consume.
 */
class TrustedOpenActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val tab = intent.getStringExtra(Push.EXTRA_TAB) ?: "overview"
        val action = intent.getStringExtra(Home.EXTRA_ACTION)
        if (!action.isNullOrBlank()) (application as JarvisApp).offerTrustedAction(action)
        startActivity(
            Intent(this, MainActivity::class.java)
                .setAction(Intent.ACTION_VIEW)
                .putExtra(Push.EXTRA_TAB, tab)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        )
        finish()
    }
}
