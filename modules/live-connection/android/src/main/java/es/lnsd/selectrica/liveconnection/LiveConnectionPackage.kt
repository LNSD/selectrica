package es.lnsd.selectrica.liveconnection

import android.app.Application
import android.content.Context
import com.facebook.react.modules.websocket.WebSocketModule
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package

/**
 * Keeps every `WebSocket` of the app on the server it was opened to. The live connection sends the session in its
 * first frame, so a dial that followed a redirect would hand the session to another server. React Native follows
 * redirects and gives JavaScript no way to refuse; with this, a redirected dial fails like any refused one.
 *
 * Expo's autolinking finds this class by its file name, which must end in `Package.kt`.
 */
class LiveConnectionPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        // Runs before any JavaScript, so before the first dial.
        override fun onCreate(application: Application) {
          WebSocketModule.setCustomClientBuilder { it.followRedirects(false) }
        }
      },
    )
}
