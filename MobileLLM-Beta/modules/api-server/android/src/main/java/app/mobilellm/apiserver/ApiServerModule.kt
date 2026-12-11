package app.mobilellm.apiserver

import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.IOException

private class PortInUseException(port: Int) :
  CodedException("Another app is already using port $port. Close it, or restart the phone, and try again.")

/**
 * A small web server for the model on this phone. It only carries requests that
 * have the right key to JS and the answers back. JS: src/state/server.ts.
 */
class ApiServerModule : Module() {
  private var server: HttpServer? = null

  override fun definition() = ModuleDefinition {
    Name("ApiServer")
    Events("onRequest", "onHangUp")

    AsyncFunction("start") { port: Int, key: String, wifi: Boolean ->
      server?.stop()
      server = null
      val next = HttpServer(
        appContext.reactContext,
        key,
        onRequest = { id, method, path, body ->
          sendEvent("onRequest", mapOf("id" to id, "method" to method, "path" to path, "body" to body))
        },
        onHangUp = { id -> sendEvent("onHangUp", mapOf("id" to id)) },
      )
      try {
        next.start(port, wifi)
      } catch (e: IOException) {
        throw PortInUseException(port)
      }
      server = next
    }

    Function("stop") {
      server?.stop()
      server = null
    }

    // None of these wait for the other app: each connection sends from its own thread.
    Function("respond") { id: Int, status: Int, json: String -> server?.respond(id, status, json) }
    Function("begin") { id: Int -> server?.begin(id) }
    Function("write") { id: Int, text: String -> server?.write(id, text) }
    Function("end") { id: Int -> server?.end(id) }

    OnDestroy {
      server?.stop()
      server = null
    }
  }
}
