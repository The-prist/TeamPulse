package com.teampulse.module.sky.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.core.io.ClassPathResource;
import org.springframework.stereotype.Service;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/** Pairs the existing region picker with a local, code-indexed gazetteer. */
@Service
public class SkyPlaces {
    record Point(double lat, double lon) {}
    record Place(String province, String city, String district, Point point) {}
    private record Name(String province, String city, String district) {}
    private record Centre(Point point, String spelling) {}
    private record Alias(Place city, Point near) {}

    private static final Set<String> MUNICIPAL = Set.of("1101", "1201", "3101", "5001", "5002");
    private static final Set<String> DIRECT = Set.of("4190", "4290", "4690", "6590");

    private final Map<Name, Place> manual = new HashMap<>();
    private final Set<Name> ambiguous = new HashSet<>();
    private final Map<String, List<Alias>> aliases = new HashMap<>();
    private final List<Place> cities = new ArrayList<>();
    private final JsonNode regions;

    public SkyPlaces(ObjectMapper mapper) throws IOException {
        try (var in = new ClassPathResource("data/pca-code.json").getInputStream()) {
            regions = mapper.readTree(in);
        }
        Map<String, Centre> centres = new HashMap<>();
        try (var br = new BufferedReader(new InputStreamReader(
                new ClassPathResource("data/sky-centres.tsv").getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                String[] fields = line.split("\t");
                Point point = new Point(Double.parseDouble(fields[1]), Double.parseDouble(fields[2]));
                centres.put(fields[0], new Centre(point, fields[3]));
            }
        }
        for (JsonNode p : regions) {
            for (JsonNode c : p.path("children")) {
                indexCity(p.path("name").asText(), c, centres);
            }
        }
    }

    public JsonNode regions() {
        return regions;
    }

    private void indexCity(String province, JsonNode c, Map<String, Centre> centres) {
        String code = c.path("code").asText();
        String path = c.path("name").asText();
        String city = MUNICIPAL.contains(code) ? province : path;
        Centre centre = centres.get(code);
        Place parent = null;
        if (centre != null) {
            parent = new Place(province, city, null, centre.point);
            cities.add(parent);
            alias(parent, centre);
            index(province, city, null, parent);
            if (!city.equals(path)) index(province, path, null, parent);
        }

        for (JsonNode d : c.path("children")) {
            String district = d.path("name").asText();
            Centre local = centres.get(d.path("code").asText());
            // "省直辖县级行政区划" has no valid common city. Never use a provincial capital.
            if (DIRECT.contains(code)) {
                if (local == null) continue;
                Place direct = new Place(province, district, null, local.point);
                cities.add(direct);
                alias(direct, local);
                index(province, path, district, direct);
                index(province, district, null, direct);
            } else if (parent != null) {
                // If a district is missing, report the actual city used and omit the district.
                Place place = local == null ? parent : new Place(province, city, district, local.point);
                if (local != null) alias(parent, local);
                index(province, path, district, place);
                if (!city.equals(path)) index(province, city, district, place);
            }
        }
    }

    private void alias(Place city, Centre centre) {
        if (!"-".equals(centre.spelling)) {
            aliases.computeIfAbsent(centre.spelling, key -> new ArrayList<>()).add(new Alias(city, centre.point));
        }
    }

    private void index(String province, String city, String district, Place value) {
        register(new Name(province, city, district), value);
        register(new Name(null, city, district), value);
    }

    private void register(Name key, Place value) {
        Place old = manual.putIfAbsent(key, value);
        if (old != null && !old.equals(value)) ambiguous.add(key);
    }

    Place manual(String province, String city, String district) {
        Name key = new Name(clean(province), clean(city), clean(district));
        return ambiguous.contains(key) ? null : manual.get(key);
    }

    private static String clean(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    Place byIp(String country, String province, String name, double lat, double lon) {
        if (clean(name) == null || name.equalsIgnoreCase("unknown") || !Double.isFinite(lat)
                || !Double.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180
                || lat == 0 && lon == 0) return null;

        if ("CN".equals(country)) {
            String spelling = name.toLowerCase(Locale.ROOT).replaceAll("[^a-z]", "");
            Place best = null;
            double limit = 80;
            for (Alias candidate : aliases.getOrDefault(spelling, List.of())) {
                double km = km(lat, lon, candidate.near);
                if (km < limit) {
                    best = candidate.city;
                    limit = km;
                }
            }
            // Transliteration variants such as Harbin/Haerbin can share a city centre.
            if (best == null) {
                limit = 18;
                for (Place place : cities) {
                    double km = km(lat, lon, place.point);
                    if (km < limit) {
                        best = place;
                        limit = km;
                    }
                }
            }
            if (best != null) return best;
        }
        // Only coarse coordinates leave the offline lookup. No client-supplied coordinates.
        return new Place(province, name, null,
                new Point(Math.rint(lat * 10) / 10, Math.rint(lon * 10) / 10));
    }

    private static double km(double lat, double lon, Point point) {
        return 111.2 * Math.hypot(lat - point.lat, (lon - point.lon) * Math.cos(Math.toRadians(lat)));
    }
}
