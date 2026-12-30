package es.lnsd.selectrica.httpcache

import okhttp3.Interceptor
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink

/**
 * Keeps OkHttp from sending a request with a body a second time by itself. When a connection it kept breaks before the
 * reply, it sends the request again on another one and tells nobody, though the server may have carried out the first:
 * a new conversation would then be made twice. A body it may write only once is what it takes as the sign not to. It
 * still tries the server's other addresses, as nothing was sent before a connection was made.
 *
 * What is safe to repeat, the app repeats itself.
 */
internal object SendOnce : Interceptor {
  override fun intercept(chain: Interceptor.Chain): Response {
    val request = chain.request()
    val body = request.body ?: return chain.proceed(request)
    return chain.proceed(request.newBuilder().method(request.method, OneShot(body)).build())
  }

  private class OneShot(private val body: RequestBody) : RequestBody() {
    override fun contentType() = body.contentType()

    override fun contentLength() = body.contentLength()

    override fun isOneShot() = true

    override fun writeTo(sink: BufferedSink) = body.writeTo(sink)
  }
}
