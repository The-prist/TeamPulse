package com.teampulse.module.sky.dto;

import io.swagger.v3.oas.annotations.media.Schema;

import java.util.List;

/**
 * 登录页「天空上下文」相关的传输对象。
 *
 * <p>这些接口只服务于登录页的氛围渲染（云量、天色、城市场景），
 * 不涉及任何业务数据，因此全部为公开接口。
 */
public final class SkyDtos {

    private SkyDtos() {
    }

    /**
     * 访客所在地＋当前天气。
     *
     * @param source      ip=离线 IP 城市定位，manual=手动选择，fallback=地点未确定
     * @param ipCity      自动定位时的城市名。手动选城不读取访客 IP。
     * @param province    生效省份
     * @param city        生效城市
     * @param district    生效区县（可能为空）
     * @param lat         生效纬度
     * @param lon         生效经度
     * @param cloudCover  云量百分比 0~100
     * @param weatherCode WMO 天气代码
     * @param precipitation 当前降水量 mm
     * @param temperature 当前气温 ℃
     * @param isDay       是否白天（1/0）
     * @param updatedAt   服务器取得天气的时间（北京时间），缓存命中保留原值
     * @param weatherStatus current=已获取，stale=最近一次缓存，unavailable=无可用数据
     * @param observedAt  气象数据对应时间（北京时间）
     * @param scope       预报范围 city 或 district
     * @param reason      无法获得地区或天气的原因代码
     */
    @Schema(name = "SkyContext", description = "访客位置与当前天气")
    public record SkyContext(
            String source,
            String ipCity,
            String province,
            String city,
            String district,
            Double lat,
            Double lon,
            Integer cloudCover,
            Integer weatherCode,
            Double precipitation,
            Double temperature,
            Integer isDay,
            String updatedAt,
            String weatherStatus,
            String observedAt,
            String scope,
            String reason
    ) {
    }

    /** 三级行政区划节点：省 → 市 → 区县 */
    @Schema(name = "SkyRegion", description = "行政区划节点")
    public record SkyRegion(String code, String name, List<SkyRegion> children) {
    }
}
