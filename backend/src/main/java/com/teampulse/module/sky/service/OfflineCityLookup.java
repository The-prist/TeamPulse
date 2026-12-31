package com.teampulse.module.sky.service;

import com.maxmind.db.Reader;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.File;
import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.List;
import java.util.Map;
import java.util.regex.Pattern;

/** Reads an optional, memory-mapped DB-IP Lite database. No network lookup of client IPs. */
@Slf4j
@Service
public class OfflineCityLookup {
    private static final Pattern V4 = Pattern.compile("[0-9]{1,3}(?:\\.[0-9]{1,3}){3}");
    private static final Pattern V6 = Pattern.compile("[0-9a-fA-F:.]{2,45}");
    private final SkyPlaces places;
    private final Reader reader;
    private final boolean trustProxy;

    public OfflineCityLookup(SkyPlaces places, @Value("${TPP_SKY_CITY_DB:}") String file,
                             @Value("${TPP_SKY_TRUST_PROXY:false}") boolean trustProxy) {
        this.places = places;
        this.trustProxy = trustProxy;
        Reader loaded = null;
        if (!file.isBlank()) {
            try {
                loaded = new Reader(new File(file), Reader.FileMode.MEMORY_MAPPED);
            } catch (IOException | RuntimeException e) {
                log.warn("Cannot open offline city database. Manual location remains available ({})",
                        e.getClass().getSimpleName());
            }
        }
        reader = loaded;
    }

    SkyPlaces.Place resolve(HttpServletRequest request) {
        if (reader == null || request == null) return null;
        InetAddress ip = client(request, trustProxy);
        if (ip == null) return null;
        try {
            Map<?, ?> row = reader.get(ip, Map.class);
            if (row == null || !(row.get("location") instanceof Map<?, ?> location)
                    || !(location.get("latitude") instanceof Number lat)
                    || !(location.get("longitude") instanceof Number lon)) return null;

            String province = null;
            if (row.get("subdivisions") instanceof List<?> subs && !subs.isEmpty()) {
                province = label(subs.get(0));
            }
            String country = row.get("country") instanceof Map<?, ?> c ? (String) c.get("iso_code") : null;
            return places.byIp(country, province, label(row.get("city")), lat.doubleValue(), lon.doubleValue());
        } catch (IOException | RuntimeException ignored) {
            // Never log, cache or send address strings to a geolocation endpoint.
            return null;
        }
    }

    private static String label(Object node) {
        if (!(node instanceof Map<?, ?> map) || !(map.get("names") instanceof Map<?, ?> names)) return null;
        if (names.get("zh-CN") instanceof String cn && !cn.isBlank()) return cn;
        return names.get("en") instanceof String en ? en : null;
    }

    static InetAddress client(HttpServletRequest request, boolean trustProxy) {
        InetAddress ip = literal(request.getRemoteAddr());
        if (ip == null) return null;
        if (trustProxy && (ip.isSiteLocalAddress() || ip.isLoopbackAddress())) {
            // Only the internal, controlled reverse proxy may set this single, overwritten header.
            ip = literal(request.getHeader("X-Real-IP"));
        }
        if (ip == null || ip.isSiteLocalAddress() || ip.isLoopbackAddress()
                || ip.isAnyLocalAddress() || ip.isLinkLocalAddress() || ip.isMulticastAddress()) return null;
        byte[] b = ip.getAddress();
        int prefix = b[0] & 255;
        int second = b[1] & 255;
        if (b.length == 16) return (prefix & 0xfe) == 0xfc ? null : ip;
        if (prefix == 0 || prefix >= 240 || (prefix == 100 && second >= 64 && second < 128)
                || (prefix == 198 && (second == 18 || second == 19))) return null;
        return ip;
    }

    // getByName must never receive a host name. In particular, reject malformed IPv4 before parsing.
    private static InetAddress literal(String value) {
        if (value == null || value.length() > 45) return null;
        try {
            if (V4.matcher(value).matches()) {
                String[] octets = value.split("\\.");
                byte[] bytes = new byte[4];
                for (int i = 0; i < bytes.length; i++) {
                    int n = Integer.parseInt(octets[i]);
                    if (n > 255) return null;
                    bytes[i] = (byte) n;
                }
                return InetAddress.getByAddress(bytes);
            }
            if (value.indexOf(':') != -1 && V6.matcher(value).matches()) return InetAddress.getByName(value);
        } catch (UnknownHostException ignored) {
            return null;
        }
        return null;
    }

    @PreDestroy
    public void close() throws IOException {
        if (reader != null) reader.close();
    }
}
