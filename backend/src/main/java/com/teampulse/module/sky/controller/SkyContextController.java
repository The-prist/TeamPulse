package com.teampulse.module.sky.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.teampulse.common.api.ApiResponse;
import com.teampulse.module.sky.dto.SkyDtos;
import com.teampulse.module.sky.service.SkyContextService;
import com.teampulse.module.sky.service.SkyPlaces;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@Tag(name = "登录页天空", description = "访客位置、当前天气、行政区划树")
@RestController
@RequestMapping("/api/v1/public")
@RequiredArgsConstructor
public class SkyContextController {
    private final SkyContextService skyContextService;
    private final SkyPlaces skyPlaces;

    @Operation(summary = "当前位置及天气", description = "自动模式离线判断出口城市，手动模式使用所选行政区。")
    @GetMapping("/sky-context")
    public ApiResponse<SkyDtos.SkyContext> skyContext(
            HttpServletRequest request, HttpServletResponse response,
            @RequestParam(required = false) String province,
            @RequestParam(required = false) String city,
            @RequestParam(required = false) String district) {
        response.setHeader("Cache-Control", "private, no-store");
        return ApiResponse.ok(skyContextService.resolve(request, province, city, district));
    }

    @Operation(summary = "行政区划树（用于登录页城市选择表单）")
    @GetMapping("/regions")
    public ApiResponse<JsonNode> regions() {
        return ApiResponse.ok(skyPlaces.regions());
    }
}
