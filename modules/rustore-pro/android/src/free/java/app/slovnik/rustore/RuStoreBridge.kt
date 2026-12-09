package app.slovnik.rustore

import android.content.Context
import android.content.Intent

@Suppress("UNUSED_PARAMETER")
internal class RuStoreBridge(context: Context) {
  fun getBillingAvailability() = availability("unconfigured", "unconfigured", NOT_CONFIGURED)
  fun getProEntitlement() = entitlement("unconfigured", "unavailable", message = NOT_CONFIGURED)
  fun restorePro() = getProEntitlement()
  fun purchasePro() = purchaseResult("unavailable", getProEntitlement(), NOT_CONFIGURED)

  companion object {
    fun forwardIntent(context: Context, intent: Intent?) = Unit
  }
}
