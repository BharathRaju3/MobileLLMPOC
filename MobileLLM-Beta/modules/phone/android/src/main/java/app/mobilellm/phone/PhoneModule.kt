package app.mobilellm.phone

import android.net.Uri
import android.os.Build
import android.view.WindowManager
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException

/** Small things Android can do that Expo's packages don't offer. JS: src/state/lock.ts and src/files.ts. */
class PhoneModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("Phone")

    AsyncFunction("hideInRecents") { hide: Boolean ->
      appContext.currentActivity?.let { activity ->
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          activity.setRecentsScreenshotEnabled(!hide)
        } else if (hide) {
          // Android 12 can't hide only the preview: this also blocks screenshots.
          activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        } else {
          activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
      }
      Unit
    }.runOnQueue(Queues.MAIN)

    // Piece by piece, so a big file never has to fit in memory.
    AsyncFunction("copyToDocument") { path: String, document: String ->
      val resolver = (appContext.reactContext ?: throw Exceptions.ReactContextLost()).contentResolver
      val output = resolver.openOutputStream(Uri.parse(document), "w") ?: throw IOException("The folder can't be written to.")
      output.use { to -> File(path).inputStream().use { from -> from.copyTo(to) } }
      Unit
    }
  }
}
