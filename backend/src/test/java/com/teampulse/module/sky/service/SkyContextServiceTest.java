package com.teampulse.module.sky.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.mock.web.MockHttpServletRequest;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

class SkyContextServiceTest {
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final SkyPlaces.Point HZ = new SkyPlaces.Point(30.27, 120.16);
    private static final SkyPlaces.Point SZ = new SkyPlaces.Point(22.54, 114.06);
    private final TestClock clock = new TestClock();
    private SkyPlaces places;

    @BeforeEach
    void load() throws Exception {
        places = new SkyPlaces(MAPPER);
    }

    @Test
    void coversAllPickerPathsIncludingMunicipalitiesAndDirectlyAdministeredCounties() {
        int count = 0;
        for (var p : places.regions()) {
            for (var c : p.path("children")) {
                for (var d : c.path("children")) {
                    var v = places.manual(p.get("name").asText(), c.get("name").asText(), d.get("name").asText());
                    assertNotNull(v, d.toString());
                    assertEquals(p.get("name").asText(), v.province());
                    assertTrue(v.point().lat() > 3 && v.point().lat() < 55);
                    assertTrue(v.point().lon() > 72 && v.point().lon() < 136);
                    assertFalse(v.city().contains("直辖县级"));
                    assertNotEquals("市辖区", v.city());
                    count++;
                }
            }
        }
        assertEquals(3056, count);
        assertEquals("白杨市", places.manual("新疆维吾尔自治区","自治区直辖县级行政区划","白杨市").city());
        assertEquals("上海市", places.manual("上海市","市辖区","浦东新区").city());
        assertEquals(43.84, places.manual(null,"吉林市",null).point().lat(), 0.01);
    }

    @Test
    void districtRequiresItsParentAndDoesNotJumpToAnotherCity() {
        var bj = places.manual("北京市", "市辖区", "朝阳区");
        var cc = places.manual("吉林省", "长春市", "朝阳区");
        assertEquals("北京市", bj.city());
        assertEquals("长春市", cc.city());
        assertTrue(cc.point().lon() - bj.point().lon() > 8);
        assertNull(places.manual("陕西省","杭州市",null));
        assertNull(places.manual(null,"市辖区",null));
        assertNull(places.manual("广东省","深圳市","海淀区"));
        assertNull(places.manual("广东省","不存在",null));
        var city = places.manual("浙江省","杭州市","临平区");
        assertNotNull(city);
        if (city.district() == null) assertEquals(HZ, city.point());
    }

    @Test
    void resolvesPinyinAndInternationalCoordinatesWithoutAssumingBeijing() {
        assertEquals("杭州市",places.byIp("CN","Zhejiang","Hangzhou",30.2742,120.155).city());
        assertEquals("哈尔滨市",places.byIp("CN","Heilongjiang","Harbin",45.8,126.53).city());
        assertEquals("西安市", places.byIp("CN","Shaanxi","Xi'an",34.34,108.94).city());
        assertEquals("长春市", places.byIp("CN","Jilin","Chaoyang",43.83,125.29).city());
        assertEquals("北京市", places.byIp("CN","Beijing","Chaoyang",39.92,116.44).city());
        assertEquals(new SkyPlaces.Point(37.4,-122.1),
                places.byIp("US","California","Mountain View",37.422,-122.085).point());
        assertNull(places.byIp("US","California",null,37.42,-122.08));
        assertNull(places.byIp("CN",null,"北京",0,0));
    }

    @Test
    void forwardedCityIsOptInAndOnlyForLocalProxy() {
        var req = new MockHttpServletRequest();
        req.setRemoteAddr("172.19.0.2");
        req.addHeader("X-Real-IP","223.5.5.5");
        assertNull(OfflineCityLookup.client(req,false));
        assertEquals("223.5.5.5",OfflineCityLookup.client(req,true).getHostAddress());
        req.setRemoteAddr("1.1.1.1");
        assertEquals("1.1.1.1",OfflineCityLookup.client(req,true).getHostAddress());
        req.setRemoteAddr("127.0.0.1");
        for (String value : List.of("10.1.2.3", "172.16.2.3", "192.168.1.2", "::1", "fc00::2",
                "169.254.1.1", "100.64.5.6", "198.18.0.7", "999.2.3.4", "no-address", "1.1.1.1,2.2.2.2")) {
            req.removeHeader("X-Real-IP");
            req.addHeader("X-Real-IP", value);
            assertNull(OfflineCityLookup.client(req,true),value);
        }
    }

    @Test
    @EnabledIfEnvironmentVariable(named = "TP_TEST_MMDB", matches = ".+")
    void readsActualIPv4AndIPv6DatabaseAndNoPersonalDataIsSent() throws Exception {
        var req = new MockHttpServletRequest();
        req.setRemoteAddr("172.17.0.10");
        try (var cities = new ReaderFixture(places)) {
            var service = new SkyContextService(cities, places, new SkyWeather(clock, this::forecast));
            for (String ip : List.of("223.5.5.5", "2400:3200::1")) {
                req.removeHeader("X-Real-IP");
                req.addHeader("X-Real-IP", ip);
                var data = service.resolve(req,null,null,null);
                assertEquals("ip", data.source());
                assertEquals("杭州市",data.city());
                assertEquals("current", data.weatherStatus());
                assertFalse(MAPPER.writeValueAsString(data).contains(ip));
                assertNull(service.resolve(req,"广东省","深圳市",null).ipCity());
            }
        }
    }

    private static final class ReaderFixture extends OfflineCityLookup implements AutoCloseable {
        ReaderFixture(SkyPlaces places) {
            super(places,System.getenv("TP_TEST_MMDB"),true);
        }
    }

    @Test
    void noLocationMeansNoForecastAndNoFakeDefaults() {
        var db = new OfflineCityLookup(places,"",false);
        var service = new SkyContextService(db, places, new SkyWeather(clock,p -> fail("No coordinates expected")));
        var noIp = service.resolve(new MockHttpServletRequest(), null, null, null);
        assertNull(noIp.city());
        assertNull(noIp.lat());
        assertNull(noIp.weatherCode());
        assertNull(noIp.updatedAt());
        assertEquals("location_unavailable",noIp.reason());
        var wrong = service.resolve(null, "北京市","市辖区","这个区不存在");
        assertEquals("unknown_area",wrong.reason());
        assertNull(wrong.temperature());
    }

    @Test
    void weatherFailureKeepsLocationOnly() {
        var service = new SkyContextService(new OfflineCityLookup(places,"",false), places,
                new SkyWeather(clock,p -> null));
        var data = service.resolve(null,"广东省","深圳市",null);
        assertEquals("manual",data.source());
        assertEquals("深圳市",data.city());
        assertEquals("weather_unavailable",data.reason());
        assertNull(data.cloudCover());
        assertNull(data.weatherCode());
        assertNull(data.observedAt());
        assertNull(data.temperature());
    }

    @Test
    void cacheRefreshesAtTenMinutesAndNeverExtendsOldObservation() {
        var calls = new AtomicInteger();
        var weather = new SkyWeather(clock,p -> calls.incrementAndGet()==1 ? forecast(p) : null);
        var first = weather.lookup(HZ);
        assertEquals("current", first.status());
        clock.advance(599);
        assertSame(first,weather.lookup(HZ));
        assertEquals(1,calls.get());
        clock.advance(1);
        var stale = weather.lookup(HZ);
        assertEquals("stale", stale.status());
        assertEquals(first.reading(), stale.reading());
        assertEquals("unavailable", weather.lookup(SZ).status());
        assertEquals(3,calls.get());
        clock.advance(3000);
        assertNull(weather.lookup(HZ).reading());
    }

    @Test
    void rejectsWrongGridMissingTemperatureAndOutdatedWeather() {
        ObjectNode payload = forecast(HZ);
        assertNotNull(SkyWeather.parse(payload,HZ,clock.instant()));
        assertNull(SkyWeather.parse(payload,SZ,clock.instant()));
        for (var field:List.of("cloud_cover","temperature_2m","precipitation","weather_code","time","is_day")) {
            ObjectNode broken = payload.deepCopy();
            ((ObjectNode) broken.get("current")).remove(field);
            assertNull(SkyWeather.parse(broken,HZ,clock.instant()),field);
        }
        assertNull(SkyWeather.parse(payload,HZ,clock.instant().minusSeconds(400)));
        assertNull(SkyWeather.parse(payload,HZ,clock.instant().plusSeconds(3601)));
        assertEquals("http://weather-egress:8080/v1/forecast?latitude=30.27&longitude=120.16",
                SkyWeather.endpoint(HZ,true).toString());
        assertEquals("api.open-meteo.com",SkyWeather.endpoint(HZ,false).getHost());
    }

    @Test
    void oneOutstandingRequestPerGridWithoutBlockingOtherLocations() throws Exception {
        var calls = new AtomicInteger();
        var started = new CountDownLatch(1);
        var release = new CountDownLatch(1);
        var weather = new SkyWeather(clock,p -> {
            if (p.equals(HZ)) {
                calls.incrementAndGet();
                started.countDown();
                try { assertTrue(release.await(5,TimeUnit.SECONDS)); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); return null; }
            }
            return forecast(p);
        });
        var pool = Executors.newFixedThreadPool(6);
        var tasks = new ArrayList<Future<SkyWeather.Result>>();
        try {
            for (int i=0; i<6; i++) tasks.add(pool.submit(() -> weather.lookup(HZ)));
            assertTrue(started.await(3,TimeUnit.SECONDS));
            assertEquals("current",weather.lookup(SZ).status());
            release.countDown();
            for (var task : tasks) assertEquals("current",task.get(3,TimeUnit.SECONDS).status());
            assertEquals(1,calls.get());
        } finally {
            release.countDown();
            pool.shutdownNow();
        }
    }

    private ObjectNode forecast(SkyPlaces.Point point) {
        var payload = MAPPER.createObjectNode().put("latitude",point.lat()).put("longitude",point.lon());
        payload.putObject("current").put("time",clock.instant().getEpochSecond()).put("temperature_2m",0.0)
                .put("cloud_cover",0).put("weather_code",0).put("is_day",0).put("precipitation",0.0);
        return payload;
    }

    private static final class TestClock extends Clock {
        private Instant at = Instant.parse("2026-12-31T09:00:00Z");
        void advance(long seconds) { at = at.plusSeconds(seconds); }
        @Override public ZoneId getZone() { return ZoneOffset.UTC; }
        @Override public Clock withZone(ZoneId zone) { return Clock.fixed(at,zone); }
        @Override public Instant instant() { return at; }
    }
}
