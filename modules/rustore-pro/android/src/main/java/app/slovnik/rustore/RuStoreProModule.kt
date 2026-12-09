package app.slovnik.rustore

import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class RuStoreProModule : Module() {
  private val bridge by lazy {
    RuStoreBridge(requireNotNull(appContext.reactContext).applicationContext)
  }

  override fun definition() = ModuleDefinition {
    Name("LexiconRuStorePro")

    AsyncFunction("getBillingAvailability") Coroutine { bridge.getBillingAvailability() }
    AsyncFunction("getProEntitlement") { bridge.getProEntitlement() }
    AsyncFunction("restorePro") Coroutine { bridge.restorePro() }
    (AsyncFunction("purchasePro") Coroutine {
      if (appContext.currentActivity == null) {
        purchaseResult("unavailable", bridge.getProEntitlement(), "Откройте приложение, чтобы продолжить покупку.")
      } else {
        bridge.purchasePro()
      }
    }).runOnQueue(Queues.MAIN)
  }
}
