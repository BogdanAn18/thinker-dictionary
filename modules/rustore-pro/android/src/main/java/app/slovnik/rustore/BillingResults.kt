package app.slovnik.rustore

internal typealias BillingResult = Map<String, Any>

internal const val NOT_CONFIGURED = "Покупки Pro в этой сборке не настроены."

internal fun availability(mode: String, status: String, message: String? = null, price: String? = null): BillingResult =
  buildMap {
    put("mode", mode)
    put("status", status)
    message?.let { put("message", it) }
    price?.let { put("formattedPrice", it) }
  }

internal fun entitlement(mode: String, status: String, verifiedAt: Long? = null, message: String? = null): BillingResult =
  buildMap {
    put("mode", mode)
    put("status", status)
    put("isPro", verifiedAt != null && (status == "verified" || status == "cached"))
    verifiedAt?.let { put("verifiedAt", it.toDouble()) }
    message?.let { put("message", it) }
  }

internal fun purchaseResult(status: String, entitlement: BillingResult, message: String? = null): BillingResult =
  buildMap {
    put("status", status)
    put("entitlement", entitlement)
    message?.let { put("message", it) }
  }
