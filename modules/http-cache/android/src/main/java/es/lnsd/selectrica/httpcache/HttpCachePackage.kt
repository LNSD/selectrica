package es.lnsd.selectrica.httpcache

import android.app.Application
import android.content.Context
import android.util.Log
import com.facebook.react.modules.network.OkHttpClientProvider
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import java.io.File

/**
 * Keeps no server reply in Android's HTTP cache, which sign-out does not reach, and removes what an earlier build left
 * there: a build from before `no-store` was sent with every request cached the workspaces and the access tokens.
 *
 * React Native's HTTP client opens the cache in `http-cache`. Without a cache nothing makes that directory again, so
 * the directory itself says whether there is something left to remove: a removal that was cut short goes on at the next
 * start, and later starts find nothing.
 *
 * The same client sends every change once (`SendOnce`).
 *
 * Expo's autolinking finds this class by its file name, which must end in `Package.kt`.
 */
class HttpCachePackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        // Runs before any JavaScript, so before the first request could open the cache.
        override fun onCreate(application: Application) {
          OkHttpClientProvider.setOkHttpClientFactory {
            OkHttpClientProvider.createClientBuilder().addInterceptor(SendOnce).build()
          }
          if (!File(application.cacheDir, "http-cache").deleteRecursively()) {
            Log.w("HttpCache", "the HTTP cache of an earlier build could not be removed; the next start tries again")
          }
        }
      },
    )
}
