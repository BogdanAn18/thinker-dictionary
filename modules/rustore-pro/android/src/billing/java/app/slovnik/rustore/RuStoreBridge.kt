package app.slovnik.rustore

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import ru.rustore.sdk.billingclient.RuStoreBillingClient
import ru.rustore.sdk.billingclient.RuStoreBillingClientFactory
import ru.rustore.sdk.billingclient.model.product.Product
import ru.rustore.sdk.billingclient.model.product.ProductType
import ru.rustore.sdk.billingclient.model.purchase.PaymentResult
import ru.rustore.sdk.billingclient.model.purchase.Purchase
import ru.rustore.sdk.billingclient.model.purchase.PurchaseAvailabilityResult
import ru.rustore.sdk.billingclient.model.purchase.PurchaseState
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

private const val META_PREFIX = "app.slovnik.dictionary.rustore."
private const val SDK_TIMEOUT = 20_000L
private const val CACHE_WINDOW = 30L * 24 * 60 * 60 * 1_000
private const val ALLOWED_CLOCK_SKEW = 5L * 60 * 1_000
private const val OFFLINE = "Не удалось связаться с RuStore. Проверьте подключение и вход в RuStore."
private const val SIGN_IN = "Войдите в RuStore, чтобы проверить покупки."
private const val STORE_UNAVAILABLE = "RuStore сейчас не может провести покупку. Проверьте, что приложение RuStore установлено и обновлено."
private const val PENDING = "RuStore ещё проверяет покупку. Попробуйте восстановить покупки немного позже."

internal class RuStoreBridge(private val context: Context) {
  private val config = StoreConfig.load(context)
  private val mode = config?.mode ?: "unconfigured"
  private val vault = config?.let { EntitlementVault(context, "${context.packageName}/${it.consoleId}/${it.productId}/$mode") }
  private val operation = Mutex()

  @Volatile private var inMemory: VerifiedPurchase? = null

  fun getProEntitlement(): BillingResult {
    if (config == null) return entitlement(mode, "unavailable", message = NOT_CONFIGURED)
    val receipt = inMemory ?: vault?.read() ?: return entitlement(mode, "none")
    val age = System.currentTimeMillis() - receipt.checkedAt
    return when {
      age < -ALLOWED_CLOCK_SKEW -> entitlement(mode, "unavailable", receipt.checkedAt, "Проверьте дату устройства и восстановите покупку через RuStore.")
      age >= CACHE_WINDOW -> entitlement(mode, "unavailable", receipt.checkedAt, "Для доступа к Pro подтвердите покупку через RuStore.")
      else -> entitlement(mode, "cached", receipt.checkedAt)
    }
  }

  suspend fun getBillingAvailability(): BillingResult {
    val activeConfig = config ?: return availability(mode, "unconfigured", NOT_CONFIGURED)
    return try {
      withTimeoutOrNull(SDK_TIMEOUT) { checkStoreProduct(client(context, activeConfig), activeConfig) }
        ?: availability(mode, "unavailable", OFFLINE)
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      availability(mode, "unavailable", OFFLINE)
    }
  }

  suspend fun restorePro(): BillingResult = operation.withLock {
    val activeConfig = config ?: return@withLock getProEntitlement()
    try {
      withTimeoutOrNull(SDK_TIMEOUT) {
        val sdk = client(context, activeConfig)
        if (!isAuthorized(sdk)) {
          return@withTimeoutOrNull cachedOrUnavailable(SIGN_IN)
        }
        val owned = getPurchases(sdk).firstOrNull { it.matches(activeConfig) }
        if (owned != null) {
          verifyAndCache(requireNotNull(owned.purchaseId))
        } else {
          inMemory = null
          vault?.clear()
          entitlement(mode, "none", message = "В текущем аккаунте RuStore нет подтверждённой покупки Pro.")
        }
      } ?: cachedOrUnavailable(OFFLINE)
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      cachedOrUnavailable(OFFLINE)
    }
  }

  suspend fun purchasePro(): BillingResult {
    val activeConfig = config ?: return declined("unavailable", NOT_CONFIGURED)
    if (!operation.tryLock()) return declined("pending", "Дождитесь завершения операции RuStore.")
    return try {
      val current = getProEntitlement()
      if (current["isPro"] == true) return purchaseResult("unavailable", current, "Pro уже активирован.")
      val sdk = client(context, activeConfig)
      val availability = withTimeoutOrNull(SDK_TIMEOUT) { checkStoreProduct(sdk, activeConfig) }
        ?: return declined("unavailable", OFFLINE)
      if (availability["status"] != "available") {
        return declined("unavailable", availability["message"] as? String ?: STORE_UNAVAILABLE)
      }
      val orderId = UUID.randomUUID().toString()
      val payment = storeRequest<PaymentResult> { success, failure ->
        sdk.purchases.purchaseProduct(
          productId = activeConfig.productId,
          orderId = orderId,
          developerPayload = activeConfig.payload,
        ).addOnSuccessListener { success(it) }.addOnFailureListener { failure(it) }
      }
      when (payment) {
        is PaymentResult.Success -> finishPayment(sdk, activeConfig, payment)
        is PaymentResult.Cancelled -> {
          discardUnpaidPurchase(sdk, activeConfig, orderId)
          declined("cancelled", "Покупка отменена.")
        }
        is PaymentResult.Failure -> declined("failed", "RuStore не завершил оплату. Если платёж прошёл, восстановите покупки.")
        is PaymentResult.InvalidPaymentState -> declined("pending", PENDING)
      }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      declined("failed", "Не удалось завершить операцию RuStore. Если платёж прошёл, восстановите покупки.")
    } finally {
      operation.unlock()
    }
  }

  private suspend fun checkStoreProduct(sdk: RuStoreBillingClient, activeConfig: StoreConfig): BillingResult {
    val available = storeRequest<Boolean> { success, failure ->
      sdk.purchases.checkPurchasesAvailability()
        .addOnSuccessListener { success(it is PurchaseAvailabilityResult.Available) }
        .addOnFailureListener { failure(it) }
    }
    if (!available) {
      return availability(mode, "unavailable", STORE_UNAVAILABLE)
    }
    if (!isAuthorized(sdk)) {
      return availability(mode, "unavailable", SIGN_IN)
    }
    val product = storeRequest<Product?> { success, failure ->
      sdk.products.getProducts(listOf(activeConfig.productId)).addOnSuccessListener { products ->
        success(products.firstOrNull {
          it.productId == activeConfig.productId && it.productType == ProductType.NON_CONSUMABLE
        })
      }.addOnFailureListener { failure(it) }
    }
    val price = product?.priceLabel?.takeIf(String::isNotBlank)
    return if (price == null) {
      availability(mode, "unavailable", "Разовая покупка Pro сейчас недоступна в каталоге RuStore.")
    } else {
      availability(mode, "available", price = price)
    }
  }

  private suspend fun finishPayment(sdk: RuStoreBillingClient, activeConfig: StoreConfig, payment: PaymentResult.Success): BillingResult {
    if (payment.sandbox != (mode == "sandbox") || payment.productId != activeConfig.productId) {
      return declined("failed", "RuStore вернул покупку для другого товара или режима. Pro не активирован.")
    }
    val purchaseId = payment.purchaseId?.takeIf(String::isNotBlank) ?: return declined("pending", PENDING)
    val confirmed = withTimeoutOrNull(SDK_TIMEOUT) {
      storeRequest<Purchase> { success, failure ->
        sdk.purchases.getPurchaseInfo(purchaseId)
          .addOnSuccessListener { success(it) }.addOnFailureListener { failure(it) }
      }
    }
    if (confirmed == null || confirmed.purchaseId != purchaseId || !confirmed.matches(activeConfig)) {
      return declined("pending", PENDING)
    }
    return purchaseResult("purchased", verifyAndCache(purchaseId))
  }

  private fun Purchase.matches(activeConfig: StoreConfig): Boolean =
    matchesProduct(activeConfig) && purchaseState == PurchaseState.CONFIRMED

  private fun Purchase.matchesProduct(activeConfig: StoreConfig): Boolean =
    !purchaseId.isNullOrBlank() && productId == activeConfig.productId && productType == ProductType.NON_CONSUMABLE &&
      developerPayload == activeConfig.payload

  private suspend fun discardUnpaidPurchase(sdk: RuStoreBillingClient, activeConfig: StoreConfig, orderId: String) {
    try {
      withTimeoutOrNull(SDK_TIMEOUT) {
        val purchaseId = getPurchases(sdk).firstOrNull {
          it.orderId == orderId && it.matchesProduct(activeConfig) &&
            (it.purchaseState == PurchaseState.CREATED || it.purchaseState == PurchaseState.INVOICE_CREATED)
        }?.purchaseId
        if (purchaseId != null) storeRequest<Unit> { success, failure ->
          sdk.purchases.deletePurchase(purchaseId)
            .addOnSuccessListener { success(Unit) }.addOnFailureListener { failure(it) }
        }
      }
    } catch (error: CancellationException) {
      throw error
    } catch (_: Exception) {
      // The user cancelled; a failed network cleanup cannot unlock Pro.
    }
  }

  private fun verifyAndCache(purchaseId: String): BillingResult {
    val receipt = VerifiedPurchase(purchaseId, System.currentTimeMillis())
    val persisted = vault?.store(receipt) == true
    inMemory = receipt
    val message = if (persisted) null else "Покупка подтверждена. После перезапуска может потребоваться восстановление через RuStore."
    return entitlement(mode, "verified", receipt.checkedAt, message)
  }

  private fun cachedOrUnavailable(message: String): BillingResult {
    val cached = getProEntitlement()
    return if (cached.containsKey("verifiedAt")) cached + ("message" to message) else entitlement(mode, "unavailable", message = message)
  }

  private fun declined(status: String, message: String) = purchaseResult(status, getProEntitlement(), message)

  private suspend fun isAuthorized(sdk: RuStoreBillingClient): Boolean = storeRequest { success, failure ->
    sdk.userInfo.getAuthorizationStatus()
      .addOnSuccessListener { success(it.authorized) }.addOnFailureListener { failure(it) }
  }

  private suspend fun getPurchases(sdk: RuStoreBillingClient): List<Purchase> = storeRequest { success, failure ->
    sdk.purchases.getPurchases().addOnSuccessListener { success(it) }.addOnFailureListener { failure(it) }
  }

  companion object {
    @Volatile private var instance: RuStoreBillingClient? = null

    @Synchronized private fun client(context: Context, config: StoreConfig): RuStoreBillingClient {
      return instance ?: RuStoreBillingClientFactory.create(
        context = context.applicationContext,
        consoleApplicationId = config.consoleId,
        deeplinkScheme = config.scheme,
        debugLogs = false,
      ).also { instance = it }
    }

    fun forwardIntent(context: Context, intent: Intent?) {
      if (intent?.action != Intent.ACTION_VIEW) return
      val config = StoreConfig.load(context) ?: return
      if (intent.data?.scheme != config.scheme) return
      runCatching { client(context, config).onNewIntent(intent) }
    }
  }
}

private suspend fun <T> storeRequest(register: ((T) -> Unit, (Throwable) -> Unit) -> Unit): T =
  suspendCancellableCoroutine { continuation ->
    register({ continuation.resume(it) }, { continuation.resumeWithException(it) })
  }

private data class StoreConfig(val mode: String, val consoleId: String, val productId: String, val scheme: String) {
  val payload: String get() = "lexicon-pro-v1/$mode/$consoleId"

  companion object {
    @Suppress("DEPRECATION")
    fun load(context: Context): StoreConfig? {
      val metadata = context.packageManager.getApplicationInfo(context.packageName, PackageManager.GET_META_DATA).metaData
        ?: return null
      val mode = metadata.getString("${META_PREFIX}mode") ?: return null
      if (mode != "production" && mode != "sandbox") return null
      if (context.packageName.endsWith(".sandbox") != (mode == "sandbox")) return null
      val consoleId = metadata.getString("${META_PREFIX}consoleId")?.removePrefix("id:") ?: return null
      val productId = metadata.getString("${META_PREFIX}productId")?.removePrefix("id:") ?: return null
      val scheme = metadata.getString("${META_PREFIX}scheme") ?: return null
      return StoreConfig(mode, consoleId, productId, scheme)
    }
  }
}
