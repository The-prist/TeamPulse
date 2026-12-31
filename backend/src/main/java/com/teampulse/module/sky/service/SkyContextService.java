package com.teampulse.module.sky.service;

import com.teampulse.module.sky.dto.SkyDtos;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

@Service
@RequiredArgsConstructor
public class SkyContextService {
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss")
            .withZone(ZoneId.of("Asia/Shanghai"));

    private final OfflineCityLookup lookup;
    private final SkyPlaces places;
    private final SkyWeather weather;

    public SkyDtos.SkyContext resolve(HttpServletRequest request, String province, String city, String district) {
        boolean manual = present(province) || present(city) || present(district);
        SkyPlaces.Place place = manual ? places.manual(province, city, district) : lookup.resolve(request);
        if (place == null) {
            return new SkyDtos.SkyContext("fallback", null, null, null, null, null, null,
                    null, null, null, null, null, null, "unavailable", null, null,
                    manual ? "unknown_area" : "location_unavailable");
        }
        SkyWeather.Result result = weather.lookup(place.point());
        SkyWeather.Reading r = result.reading();
        String scope = place.district() == null ? "city" : "district";
        return new SkyDtos.SkyContext(manual ? "manual" : "ip", manual ? null : place.city(),
                place.province(), place.city(), place.district(), place.point().lat(), place.point().lon(),
                r == null ? null : r.cloud(), r == null ? null : r.code(), r == null ? null : r.rain(),
                r == null ? null : r.temperature(), r == null ? null : r.day(),
                r == null ? null : TIME.format(r.fetchedAt()), result.status(),
                r == null ? null : TIME.format(r.observedAt()), scope,
                r == null ? "weather_unavailable" : null);
    }

    private static boolean present(String value) {
        return value != null && !value.isBlank();
    }
}
