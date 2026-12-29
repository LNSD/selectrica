package es.lnsd.selectrica.phonemode

import android.content.res.Configuration
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Says whether the phone is light or dark, whatever mode the app has asked Android for. React Native answers for the
 * activity, which a mode the app asked for overrides until Android has drawn the next one. The application's own
 * configuration is never overridden, and is where Android's own "follow the system" takes the mode from.
 */
class PhoneModeModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PhoneMode")

    Function("current") {
      val application = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
      val night = application.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
      if (night == Configuration.UI_MODE_NIGHT_YES) "dark" else "light"
    }
  }
}
