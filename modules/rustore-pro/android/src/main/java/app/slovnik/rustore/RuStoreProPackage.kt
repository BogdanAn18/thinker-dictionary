package app.slovnik.rustore

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactActivityLifecycleListener

class RuStoreProPackage : Package {
  override fun createReactActivityLifecycleListeners(activityContext: Context): List<ReactActivityLifecycleListener> {
    return listOf(object : ReactActivityLifecycleListener {
      override fun onCreate(activity: Activity?, savedInstanceState: Bundle?) {
        if (savedInstanceState == null) RuStoreBridge.forwardIntent(activityContext, activity?.intent)
      }

      override fun onNewIntent(intent: Intent?): Boolean {
        RuStoreBridge.forwardIntent(activityContext, intent)
        return false
      }
    })
  }
}
