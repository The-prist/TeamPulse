package com.teampulse.module.audit.aspect;

import com.teampulse.common.api.ApiResponse;
import com.teampulse.module.attendance.entity.AttendanceRecord;
import com.teampulse.module.attendance.entity.AttendanceRule;
import com.teampulse.module.attendance.entity.IotDevice;
import com.teampulse.module.audit.annotation.Audited;
import java.util.Map;
import com.teampulse.module.audit.entity.AuditLog;
import com.teampulse.module.audit.service.AuditLogService;
import com.teampulse.security.LoginUser;
import com.teampulse.security.SecurityUtils;
import jakarta.servlet.http.HttpServletRequest;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.slf4j.MDC;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;

/**
 * 审计切面：拦截 {@link Audited} 注解的方法，把「谁、在什么时候、做了什么、成没成」写进 audit_log。
 *
 * <p>三条设计约束：
 * <ol>
 *   <li><b>不影响主流程</b>：写审计失败只打 warn，绝不把业务异常带出去；</li>
 *   <li><b>失败也要记</b>：业务异常穿过切面时，先把 FAILURE 记下来再原样抛出；</li>
 *   <li><b>与日志对齐</b>：traceId 取自 MDC（由 RequestObservabilityFilter 写入），
 *       页面上的 traceId 能直接对应到服务端日志，也能对应到这条审计。</li>
 * </ol>
 */
@Slf4j
@Aspect
@Component
@RequiredArgsConstructor
public class AuditLogAspect {

    private static final int MAX_TEXT = 250;

    private final AuditLogService auditLogService;

    @Around("@annotation(audited)")
    public Object around(ProceedingJoinPoint pjp, Audited audited) throws Throwable {
        long start = System.currentTimeMillis();
        try {
            Object result = pjp.proceed();
            write(audited, pjp, result, "SUCCESS", null, System.currentTimeMillis() - start);
            return result;
        } catch (Throwable ex) {
            // 失败也要留痕：否则「谁尝试删了但被拒绝」这类关键线索会丢
            write(audited, pjp, null, "FAILURE", ex.getMessage(), System.currentTimeMillis() - start);
            throw ex;
        }
    }

    private void write(Audited audited, ProceedingJoinPoint pjp, Object response, String result, String errorMsg, long costMs) {
        try {
            AuditLog entry = new AuditLog();
            entry.setModule(audited.module());
            entry.setAction(audited.action());
            entry.setDetail(truncate(audited.detail()));
            entry.setResult(result);
            entry.setErrorMsg(truncate(errorMsg));
            entry.setCostMs((int) costMs);
            entry.setTraceId(MDC.get("traceId"));

            LoginUser user = SecurityUtils.currentUserOrNull();
            if (user != null) {
                entry.setActorId(user.getUserId());
                entry.setActorName(user.getNickname() != null ? user.getNickname() : user.getUsername());
                entry.setActorRole(user.getRole());
            }

            entry.setResource(audited.module());
            entry.setResourceId(resourceId(audited.action(), pjp.getArgs(), response));

            fillRequest(entry);
            auditLogService.record(entry);
        } catch (Exception ex) {
            // 审计失败不能影响业务返回
            log.warn("审计日志写入失败 action={}：{}", audited.action(), ex.getMessage());
        }
    }

    private void fillRequest(AuditLog entry) {
        if (!(RequestContextHolder.getRequestAttributes() instanceof ServletRequestAttributes attrs)) {
            return;
        }
        HttpServletRequest request = attrs.getRequest();
        entry.setMethod(request.getMethod());
        entry.setPath(truncate(request.getRequestURI()));
        entry.setIp(clientIp(request));
        String ua = request.getHeader("User-Agent");
        entry.setUserAgent(truncate(ua));
    }

    /** 反向代理下优先取 X-Forwarded-For 的第一段 */
    private String clientIp(HttpServletRequest request) {
        String forwarded = request.getHeader("X-Forwarded-For");
        if (forwarded != null && !forwarded.isBlank()) {
            String first = forwarded.split(",")[0].trim();
            if (!first.isEmpty()) {
                return truncate(first);
            }
        }
        return truncate(request.getRemoteAddr());
    }

    /** 只记录明确的资源标识。创建设备的返回体还包含一次性密钥，禁止序列化参数或整个响应。 */
    static String resourceId(String action, Object[] args, Object response) {
        Object data = response instanceof ApiResponse<?> api ? api.getData() : null;
        Map<?, ?> fields = data instanceof Map<?, ?> map ? map : Map.of();
        Object id = switch (action) {
            case "device.create" -> fields.get("device") instanceof IotDevice device ? device.getId() : null;
            case "attendance.rule.update" -> data instanceof AttendanceRule rule ? rule.getId() : null;
            case "attendance.manual" -> data instanceof AttendanceRecord record ? record.getId() : null;
            case "user.create" -> fields.get("userId");
            case "team.create" -> fields.get("teamId");
            case "sensitive.create" -> fields.get("wordId");
            case "library.folder", "library.upload" -> data;
            case "library.organize", "library.tags" -> args != null && args.length > 0 ? args[0] : null; // 批量编辑，关联整个空间
            default -> {
                int index = action.startsWith("library.") ? 1 : 0;
                yield args != null && args.length > index ? args[index] : null;
            }
        };
        if (id instanceof Number number) return Long.toString(number.longValue());
        if (action.startsWith("library.") && id instanceof String key && key.length() <= 64) return key;
        return null;
    }

    private static String truncate(String text) {
        if (text == null) {
            return null;
        }
        String trimmed = text.trim();
        return trimmed.length() <= MAX_TEXT ? trimmed : trimmed.substring(0, MAX_TEXT) + "…";
    }
}
