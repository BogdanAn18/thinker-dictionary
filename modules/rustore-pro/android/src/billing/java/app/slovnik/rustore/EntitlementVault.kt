package app.slovnik.rustore

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal data class VerifiedPurchase(val id: String, val checkedAt: Long)

internal class EntitlementVault(context: Context, private val scope: String) {
  private val preferences = context.getSharedPreferences("lexicon_rustore_entitlements", Context.MODE_PRIVATE)
  private val keyAlias = "lexicon_rustore_entitlement_v1"

  fun read(): VerifiedPurchase? = runCatching {
    val saved = preferences.getString(scope, null) ?: return@runCatching null
    val parts = saved.split('.')
    if (parts.size != 2) return@runCatching null
    val cipher = newCipher()
    cipher.init(Cipher.DECRYPT_MODE, keyStore().getKey(keyAlias, null), GCMParameterSpec(128, decode(parts[0])))
    cipher.updateAAD(scope.toByteArray(Charsets.UTF_8))
    val payload = JSONObject(cipher.doFinal(decode(parts[1])).toString(Charsets.UTF_8))
    val id = payload.getString("id")
    val checkedAt = payload.getLong("checkedAt")
    if (id.isBlank() || checkedAt <= 0L) null else VerifiedPurchase(id, checkedAt)
  }.getOrNull()

  fun store(purchase: VerifiedPurchase): Boolean = runCatching {
    val cipher = newCipher()
    cipher.init(Cipher.ENCRYPT_MODE, keyForWriting())
    cipher.updateAAD(scope.toByteArray(Charsets.UTF_8))
    val payload = JSONObject().put("id", purchase.id).put("checkedAt", purchase.checkedAt).toString()
    val token = "${encode(cipher.iv)}.${encode(cipher.doFinal(payload.toByteArray(Charsets.UTF_8)))}"
    preferences.edit().putString(scope, token).commit()
  }.getOrDefault(false)

  fun clear() {
    preferences.edit().remove(scope).apply()
  }

  private fun keyStore() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
  private fun newCipher() = Cipher.getInstance("AES/GCM/NoPadding")
  private fun encode(value: ByteArray) = Base64.encodeToString(value, Base64.NO_WRAP)
  private fun decode(value: String) = Base64.decode(value, Base64.NO_WRAP)

  private fun keyForWriting(): SecretKey {
    (keyStore().getKey(keyAlias, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
      init(
        KeyGenParameterSpec.Builder(keyAlias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .build()
      )
      generateKey()
    }
  }
}
