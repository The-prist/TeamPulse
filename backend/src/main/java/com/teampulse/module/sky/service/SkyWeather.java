package com.teampulse.module.sky.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.teampulse.module.sky.service.SkyPlaces.Point;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.function.Function;

/** Only accepts a city or administrative centre. Never forwards headers or user inputs. */
@Service
public class SkyWeather {
    static final String FIELDS = "cloud_cover,weather_code,precipitation,temperature_2m,is_day";
    private static final Duration REFRESH = Duration.ofMinutes(10);
    private static final Duration MAX_AGE = Duration.ofHours(1);
    private static final Set<Integer> CODES = Set.of(0, 1, 2, 3, 45, 48, 51, 53, 55, 56, 57, 61,
            63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99);
    record Reading(int cloud, int code, double rain, double temperature, int day,
                   Instant observedAt, Instant fetchedAt) {}
    record Result(Reading reading, String status) {
        static final Result MISSING = new Result(null, "unavailable");
    }
    private record Entry(Result result, Instant retryAt) {}

    private final Clock clock;
    private final Function<Point, JsonNode> fetch;
    // Leave Tomcat workers available to the login and file APIs even during an upstream outage.
    private final Semaphore waiters = new Semaphore(10);
    private final Map<Point, Entry> cache = new LinkedHashMap<>(64, .75f, true);
    private final Map<Point, CompletableFuture<Result>> pending = new HashMap<>();

    @Autowired
    public SkyWeather(ObjectMapper mapper, @Value("${TPP_SKY_GATEWAY:false}") boolean gateway) {
        this(Clock.systemUTC(), client(mapper, gateway));
    }

    SkyWeather(Clock clock, Function<Point, JsonNode> fetch) {
        this.clock = clock;
        this.fetch = fetch;
    }

    static URI endpoint(Point point, boolean gateway) {
        String coords = String.format(Locale.ROOT, "?latitude=%.2f&longitude=%.2f", point.lat(), point.lon());
        if (gateway) return URI.create("http://weather-egress:8080/v1/forecast" + coords);
        return URI.create("https://api.open-meteo.com/v1/forecast" + coords
                + "&current=" + FIELDS + "&timeformat=unixtime&timezone=UTC");
    }

    private static Function<Point, JsonNode> client(ObjectMapper mapper, boolean gateway) {
        HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3))
                .followRedirects(HttpClient.Redirect.NEVER).build();
        return point -> {
            HttpRequest req = HttpRequest.newBuilder(endpoint(point, gateway))
                    .timeout(Duration.ofSeconds(6))
                    .header("User-Agent", "TeamPulse-Sky/2.0").header("Accept", "application/json")
                    .GET().build();
            try {
                var response = http.send(req, HttpResponse.BodyHandlers.ofByteArray());
                if (response.statusCode() != 200 || response.body().length > 32768) return null;
                return mapper.readTree(response.body());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return null;
            } catch (IOException e) {
                return null;
            }
        };
    }

    Result lookup(Point point) {
        Entry old;
        CompletableFuture<Result> active;
        boolean leader;
        synchronized (cache) {
            old = cache.get(point);
            if (old != null && clock.instant().isBefore(old.retryAt) && usable(old)) return old.result;
            if (!waiters.tryAcquire()) return fallback(old);
            active = pending.get(point);
            leader = active == null;
            if (leader) {
                active = new CompletableFuture<>();
                pending.put(point, active);
            }
        }
        try {
            if (!leader) return active.get(7, TimeUnit.SECONDS);
            Reading fresh;
            try {
                fresh = parse(fetch.apply(point), point, clock.instant());
            } catch (RuntimeException ignored) {
                fresh = null;
            }
            Result result = fresh == null ? fallback(old) : new Result(fresh, "current");
            // Temporarily suppress retries, but never refresh the timestamp of a stale reading.
            Duration delay = fresh == null ? Duration.ofSeconds(5) : REFRESH;
            synchronized (cache) {
                cache.put(point, new Entry(result, clock.instant().plus(delay)));
                if (cache.size() > 1024) cache.remove(cache.keySet().iterator().next());
                pending.remove(point);
            }
            active.complete(result);
            return result;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return fallback(old);
        } catch (java.util.concurrent.ExecutionException | java.util.concurrent.TimeoutException e) {
            return fallback(old);
        } finally {
            waiters.release();
        }
    }

    private boolean usable(Entry entry) {
        Reading reading = entry.result.reading;
        return reading == null || reading.observedAt.plus(MAX_AGE).isAfter(clock.instant());
    }

    private Result fallback(Entry entry) {
        return entry == null || entry.result.reading == null || !usable(entry)
                ? Result.MISSING : new Result(entry.result.reading, "stale");
    }

    static Reading parse(JsonNode json, Point point, Instant now) {
        if (json == null || !near(json.path("latitude"), point.lat()) || !near(json.path("longitude"), point.lon())) {
            return null;
        }
        var data = json.path("current");
        if (!data.path("time").isIntegralNumber() || !data.path("weather_code").isIntegralNumber()
                || !data.path("cloud_cover").isIntegralNumber() || !data.path("is_day").isIntegralNumber()
                || !data.path("temperature_2m").isNumber() || !data.path("precipitation").isNumber()) return null;
        long seconds = data.get("time").asLong();
        if (seconds <= now.minus(MAX_AGE).getEpochSecond() || seconds > now.plusSeconds(300).getEpochSecond()) return null;
        int code = data.get("weather_code").asInt();
        int cloud = data.get("cloud_cover").asInt();
        double rain = data.get("precipitation").asDouble();
        double temperature = data.get("temperature_2m").asDouble();
        int day = data.get("is_day").asInt();
        if (!CODES.contains(code) || cloud < 0 || cloud > 100 || (day != 0 && day != 1)
                || !Double.isFinite(rain) || rain < 0 || !Double.isFinite(temperature)
                || temperature < -100 || temperature > 65) return null;
        return new Reading(cloud, code, rain, temperature, day, Instant.ofEpochSecond(seconds), now);
    }

    private static boolean near(JsonNode node, double requested) {
        return node.isNumber() && Math.abs(node.asDouble() - requested) < 1;
    }
}
