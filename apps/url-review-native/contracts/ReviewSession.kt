package com.carlosandmunoz.urlreview.contracts

/**
 * Cross-platform session contract for URL Review native auth + pay.
 * See [apps/url-review-native/docs/AUTH_PAY_DEMO.md](../docs/AUTH_PAY_DEMO.md).
 * iOS: mirror as `ReviewSession` in Swift when implementing #4496 (do not fork field names).
 */

/** Demo vs store purchase wiring — never persist fake receipts in [.Stub]. */
enum class DemoAuthPayMode {
    /** Local unlock only; no StoreKit / Play calls. */
    Stub,

    /** StoreKit 2 / Play Billing; receipts go to #4501. */
    StoreBilling,

    /** Open web `pay.html` in Custom Tab / SFSafariViewController (M1 escape hatch). */
    WebCheckoutHandoff,
}

data class ReviewSessionSnapshot(
    val deviceId: String,
    val reportId: String? = null,
    val host: String? = null,
    val email: String? = null,
    val sessionToken: String? = null,
    val paid: Boolean = false,
    val free: Boolean = false,
    val locked: Boolean = true,
    val addons: List<String> = emptyList(),
    val softLeft: Int? = null,
    val softCap: Int? = null,
)

object DemoAuthPayStub {
  const val FIXLIST_USD = 5

    /**
     * Simulates a successful $5 fixlist unlock for store review / QA sim.
     * Production replaces this with purchase + #4501 fulfill + [ReviewApi.openReport] refresh.
     */
    fun simulateFixlistUnlock(session: ReviewSessionSnapshot): ReviewSessionSnapshot =
        session.copy(
            paid = true,
            locked = false,
            addons = listOf("fixlist"),
        )

    /** Cases stay frosted after fixlist — matches web fix-list vs full-report split. */
    fun casesStillLocked(session: ReviewSessionSnapshot): Boolean =
        "cases" !in session.addons && "report" !in session.addons
}