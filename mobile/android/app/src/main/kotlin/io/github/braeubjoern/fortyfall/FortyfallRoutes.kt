package io.github.braeubjoern.fortyfall

import com.getcapacitor.ProcessedRoute
import com.getcapacitor.RouteProcessor

// The pages of the app: a route of routes.json "app" is answered with its page in the app's folder. Any other
// path is served as it is, so the pages' own files (css, js, fonts) and the start page keep their names.
class FortyfallRoutes(private val routes: Map<String, String>) : RouteProcessor {

    // Capacitor asks for the start page with its base folder ("public") and expects the folder in the answer;
    // for the other requests the answer is relative to the base folder, as the path of the file itself.
    override fun process(basePath: String, path: String): ProcessedRoute {
        val clean = withoutQuery(path)
        val target = pageFor(clean)?.let { "/$it" } ?: clean
        return ProcessedRoute().apply {
            this.path = if (basePath.isEmpty()) target else basePath + target
            isAsset = true
        }
    }

    // The page file of a route ("play.html" for "/play"), or null for any other path.
    fun pageFor(path: String): String? = routes[withoutQuery(path)]

    // The query is not part of the route: /play?pin=1 is the page of /play.
    private fun withoutQuery(path: String): String = path.substringBefore('?').substringBefore('#')

    companion object {
        // routes.json is written by the build (mobile/scripts/build.mjs --native capacitor) in the app's folder.
        // Its shape is fixed, so a section ("app", or "lan" for the LAN server) is read by a pattern: no JSON library is needed.
        fun parse(json: String, section: String = "app"): Map<String, String> {
            val body = Regex("\"$section\"\\s*:\\s*\\{([^}]*)\\}").find(json)?.groupValues?.get(1) ?: return emptyMap()
            return Regex("\"([^\"]+)\"\\s*:\\s*\"([^\"]+)\"")
                .findAll(body)
                .associate { it.groupValues[1] to it.groupValues[2] }
        }
    }
}
