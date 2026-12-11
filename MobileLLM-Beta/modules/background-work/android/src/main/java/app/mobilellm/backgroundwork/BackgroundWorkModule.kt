package app.mobilellm.backgroundwork

import android.content.Context
import android.content.Intent
import android.os.Build
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** JS: src/state/awake.ts. */
class BackgroundWorkModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("BackgroundWork")

    Function("start") { title: String ->
      val intent = Intent(context, BackgroundWorkService::class.java)
        .setAction(BackgroundWorkService.ACTION_START)
        .putExtra(BackgroundWorkService.EXTRA_TITLE, title)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        context.startForegroundService(intent)
      } else {
        context.startService(intent)
      }
      Unit
    }

    // An intent rather than stopService(): it arrives after the start, so a
    // reply that ends at once can't stop the service before it has called
    // startForeground(), which Android answers by crashing the app.
    Function("stop") {
      context.startService(
        Intent(context, BackgroundWorkService::class.java).setAction(BackgroundWorkService.ACTION_STOP)
      )
      Unit
    }
  }
}
