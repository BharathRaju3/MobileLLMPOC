package app.mobilellm.apiserver

import android.content.Context
import android.os.PowerManager
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.net.Inet6Address
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/**
 * As much HTTP/1.1 as one API needs: one request per connection, a JSON answer
 * or a stream of events. The key is checked before anything of the request's
 * body is read, and nothing is logged.
 *
 * There are no CORS headers on purpose: a web page in a browser can't use it.
 */
internal class HttpServer(
  private val context: Context?,
  key: String,
  private val onRequest: (id: Int, method: String, path: String, body: String) -> Unit,
  private val onHangUp: (id: Int) -> Unit,
) {
  private val expected = "Bearer $key".toByteArray()
  private val ids = AtomicInteger()
  private val connections = ConcurrentHashMap<Int, Connection>()

  @Volatile private var socket: ServerSocket? = null

  /** Throws when the port is taken. `wifi`: also for other devices on the network. */
  fun start(port: Int, wifi: Boolean) {
    val server = ServerSocket()
    try {
      server.reuseAddress = true
      val address = if (wifi) InetSocketAddress(port) else InetSocketAddress(InetAddress.getByName("127.0.0.1"), port)
      server.bind(address, BACKLOG)
    } catch (e: IOException) {
      server.close()
      throw e
    }
    socket = server
    thread("accept") { accept(server) }
  }

  fun stop() {
    try {
      socket?.close()
    } catch (e: IOException) {
      // It is gone either way.
    }
    socket = null
    connections.values.forEach { it.close() }
  }

  fun respond(id: Int, status: Int, json: String) {
    val body = json.toByteArray()
    connections[id]?.send(head(status, "application/json; charset=utf-8", body.size) + body, last = true)
  }

  fun begin(id: Int) {
    connections[id]?.send(head(200, "text/event-stream; charset=utf-8", null))
  }

  fun write(id: Int, text: String) {
    connections[id]?.send(text.toByteArray())
  }

  fun end(id: Int) {
    connections[id]?.send(ByteArray(0), last = true)
  }

  private fun accept(server: ServerSocket) {
    while (!server.isClosed) {
      val client = try {
        server.accept()
      } catch (e: IOException) {
        if (server.isClosed) return
        Thread.sleep(100) // e.g. out of file handles: don't spin
        continue
      }
      if (connections.size >= MAX_CONNECTIONS || !isNearby(client.inetAddress)) {
        closeQuietly(client)
        continue
      }
      val connection = Connection(ids.incrementAndGet(), client)
      connections[connection.id] = connection
      // stop() may have gone through the connections just before this one was added.
      if (server.isClosed) connection.close()
      thread("connection") { connection.run() }
    }
  }

  private inner class Connection(val id: Int, private val client: Socket) {
    private val outgoing = LinkedBlockingQueue<Pair<ByteArray, Boolean>>()

    fun send(bytes: ByteArray, last: Boolean = false) {
      outgoing.put(bytes to last)
    }

    /** Asked for by some apps before they send a long body. */
    fun sayContinue() = client.getOutputStream().run {
      write("HTTP/1.1 100 Continue\r\n\r\n".toByteArray())
      flush()
    }

    fun close() = closeQuietly(client)

    fun run() {
      var handedOver = false
      var finished = false
      try {
        client.tcpNoDelay = true
        client.soTimeout = READ_TIMEOUT_MS
        val input = BufferedInputStream(client.getInputStream())
        val request = read(input) ?: return
        val wake = wakeLock()
        try {
          handedOver = true
          onRequest(id, request.method, request.path, request.body)
          answer(input)
          finished = true
        } finally {
          if (wake?.isHeld == true) wake.release()
        }
      } catch (e: Refused) {
        refuse(e)
      } catch (e: IOException) {
        // Hung up, or too slow.
      } finally {
        connections.remove(id)
        close()
        if (handedOver && !finished) onHangUp(id)
      }
    }

    /** Sends what JS gives, and looks now and then whether the other app is still there. */
    private fun answer(input: InputStream) {
      val output = client.getOutputStream()
      client.soTimeout = 1
      while (true) {
        val next = outgoing.poll(HANG_UP_CHECK_MS, TimeUnit.MILLISECONDS)
        if (next != null) {
          output.write(next.first)
          output.flush()
          if (next.second) return
          continue
        }
        try {
          if (input.read() < 0) throw IOException("hung up")
        } catch (e: SocketTimeoutException) {
          // Quiet is good.
        }
      }
    }

    private fun refuse(e: Refused) {
      try {
        val body = """{"error":{"message":"${e.message}","type":"error","code":"${e.code}"}}""".toByteArray()
        client.getOutputStream().apply {
          write(head(e.status, "application/json; charset=utf-8", body.size) + body)
          flush()
        }
        // Closing with something unread would take the answer back before it was seen.
        client.shutdownOutput()
        client.soTimeout = 500
        val input = client.getInputStream()
        val buffer = ByteArray(8192)
        var left = MAX_HEAD_BYTES
        while (left > 0) {
          val read = input.read(buffer)
          if (read < 0) break
          left -= read
        }
      } catch (ignored: IOException) {
        // They didn't wait for it.
      }
    }

    private fun wakeLock(): PowerManager.WakeLock? = try {
      context?.getSystemService(PowerManager::class.java)
        ?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MobileLLM:api")
        ?.apply { acquire(MAX_WAKE_MS) }
    } catch (e: RuntimeException) {
      null // It works without while the screen is on.
    }
  }

  // ------------------------------------------------------------- reading -----

  private class Request(val method: String, val path: String, val body: String)

  private class Refused(val status: Int, val code: String, message: String) : Exception(message)

  /** Null when the other side closed without asking anything. */
  private fun Connection.read(input: InputStream): Request? {
    val budget = intArrayOf(MAX_HEAD_BYTES)
    val first = readLine(input, budget) ?: return null
    val parts = first.split(' ')
    if (parts.size != 3 || !parts[2].startsWith("HTTP/1.")) throw Refused(400, "invalid_request", "This isn't an HTTP request.")
    val headers = HashMap<String, String>()
    while (true) {
      val line = readLine(input, budget) ?: return null
      if (line.isEmpty()) break
      val colon = line.indexOf(':')
      if (colon > 0) headers[line.substring(0, colon).trim().lowercase()] = line.substring(colon + 1).trim()
    }

    val given = (headers["authorization"] ?: "").toByteArray()
    if (!MessageDigest.isEqual(given, expected)) throw Refused(401, "invalid_api_key", "The API key is missing or wrong.")

    if (headers["expect"].equals("100-continue", ignoreCase = true)) sayContinue()
    val body = when {
      headers["transfer-encoding"].equals("chunked", ignoreCase = true) -> readChunked(input)
      headers["transfer-encoding"] != null -> throw Refused(501, "not_supported", "Only chunked transfer encoding is supported.")
      else -> {
        val length = headers["content-length"]?.let { it.toLongOrNull() ?: -1 } ?: 0
        if (length < 0) throw Refused(400, "invalid_request", "The content length isn't a number.")
        if (length > MAX_BODY_BYTES) throw tooBig()
        readExactly(input, length.toInt())
      }
    }
    return Request(parts[0], parts[1].substringBefore('?'), String(body, Charsets.UTF_8))
  }

  private fun tooBig() = Refused(413, "too_big", "The request is too big.")

  private fun readLine(input: InputStream, budget: IntArray): String? {
    val line = ByteArrayOutputStream()
    while (true) {
      val byte = input.read()
      if (byte < 0) return null
      if (--budget[0] < 0) throw Refused(431, "too_big", "The request's headers are too big.")
      if (byte == '\n'.code) return line.toString("UTF-8").removeSuffix("\r")
      line.write(byte)
    }
  }

  private fun readExactly(input: InputStream, length: Int): ByteArray {
    val body = ByteArray(length)
    var at = 0
    while (at < length) {
      val read = input.read(body, at, length - at)
      if (read < 0) throw IOException("hung up")
      at += read
    }
    return body
  }

  private fun readChunked(input: InputStream): ByteArray {
    val body = ByteArrayOutputStream()
    while (true) {
      val budget = intArrayOf(1024)
      val line = readLine(input, budget) ?: throw IOException("hung up")
      val size = line.substringBefore(';').trim().toIntOrNull(16) ?: -1
      if (size < 0) throw Refused(400, "invalid_request", "The request's chunks are damaged.")
      if (body.size() + size.toLong() > MAX_BODY_BYTES) throw tooBig()
      if (size == 0) break
      body.write(readExactly(input, size))
      readLine(input, budget)
    }
    // Whatever follows the last chunk isn't needed.
    val budget = intArrayOf(MAX_HEAD_BYTES)
    while (!readLine(input, budget).isNullOrEmpty()) Unit
    return body.toByteArray()
  }

  private companion object {
    const val BACKLOG = 16
    const val MAX_CONNECTIONS = 16
    const val MAX_HEAD_BYTES = 32 * 1024
    const val MAX_BODY_BYTES = 4L * 1024 * 1024
    const val READ_TIMEOUT_MS = 15_000
    const val HANG_UP_CHECK_MS = 500L
    const val MAX_WAKE_MS = 15 * 60 * 1000L

    val REASONS = mapOf(
      200 to "OK", 400 to "Bad Request", 401 to "Unauthorized", 404 to "Not Found", 405 to "Method Not Allowed",
      413 to "Content Too Large", 429 to "Too Many Requests", 431 to "Request Header Fields Too Large", 501 to "Not Implemented",
    )

    fun head(status: Int, type: String, length: Int?): ByteArray = buildString {
      append("HTTP/1.1 $status ${REASONS[status] ?: "Error"}\r\n")
      append("Content-Type: $type\r\n")
      if (length != null) append("Content-Length: $length\r\n")
      append("Cache-Control: no-store\r\n")
      append("X-Content-Type-Options: nosniff\r\n")
      append("Connection: close\r\n\r\n")
    }.toByteArray()

    /** On this phone or its own network. Mobile data can make a phone reachable from the whole internet. */
    fun isNearby(from: InetAddress): Boolean =
      from.isLoopbackAddress || from.isSiteLocalAddress || from.isLinkLocalAddress ||
        (from is Inet6Address && (from.address[0].toInt() and 0xfe) == 0xfc)

    fun closeQuietly(socket: Socket) {
      try {
        socket.close()
      } catch (e: IOException) {
        // It is gone either way.
      }
    }

    fun thread(name: String, work: () -> Unit) {
      Thread(work, "api-server-$name").apply { isDaemon = true }.start()
    }
  }
}
