package dev.paul.check;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;

import com.sun.net.httpserver.HttpServer;

/** A stand-in LanguageTool HTTP server for tests: records requests, returns canned JSON. */
final class FakeLanguageTool implements AutoCloseable {

    final List<Map<String, String>> checks = new CopyOnWriteArrayList<>();
    volatile String checkResponse = "{\"matches\":[]}";
    volatile int checkStatus = 200;

    private final HttpServer server;

    FakeLanguageTool() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v2/check", exchange -> {
            String body = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            checks.add(parseForm(body));
            respond(exchange, checkStatus, checkResponse);
        });
        server.createContext("/v2/languages", exchange -> respond(exchange, 200, """
                [{"name":"German (Germany)","code":"de","longCode":"de-DE"},
                 {"name":"English (GB)","code":"en","longCode":"en-GB"},
                 {"name":"english (US)","code":"en","longCode":"en-US"}]"""));
        server.start();
    }

    String url() {
        return "http://127.0.0.1:" + server.getAddress().getPort() + "/";
    }

    private static void respond(com.sun.net.httpserver.HttpExchange exchange, int status, String json)
            throws IOException {
        byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().add("Content-Type", "application/json");
        exchange.sendResponseHeaders(status, bytes.length);
        try (OutputStream out = exchange.getResponseBody()) {
            out.write(bytes);
        }
    }

    private static Map<String, String> parseForm(String body) {
        Map<String, String> form = new LinkedHashMap<>();
        for (String pair : body.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0) {
                form.put(URLDecoder.decode(pair.substring(0, eq), StandardCharsets.UTF_8),
                        URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8));
            }
        }
        return form;
    }

    @Override
    public void close() {
        server.stop(0);
    }
}
