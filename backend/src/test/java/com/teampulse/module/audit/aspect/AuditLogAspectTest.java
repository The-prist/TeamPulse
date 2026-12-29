package com.teampulse.module.audit.aspect;

import com.teampulse.common.api.ApiResponse;
import com.teampulse.module.attendance.entity.AttendanceRecord;
import com.teampulse.module.attendance.entity.IotDevice;
import java.util.Map;
import org.junit.jupiter.api.Test;

import static com.teampulse.module.audit.aspect.AuditLogAspect.resourceId;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

class AuditLogAspectTest {

    @Test
    void createAuditsOnlyExplicitIds() {
        IotDevice device = new IotDevice();
        device.setId(42L);
        Object response = ApiResponse.ok(Map.of("device", device, "secret", "only-for-device"));
        assertEquals("42", resourceId("device.create", new Object[]{new Object()}, response));
        assertNull(resourceId("device.create", null, ApiResponse.ok(Map.of("secret", "only-for-device"))));
        assertEquals("13", resourceId("user.create", null, ApiResponse.ok(Map.of("userId", 13L))));
        assertNull(resourceId("user.create", new Object[]{"private"}, null));
        AttendanceRecord record = new AttendanceRecord();
        record.setId(1L);
        assertEquals("1", resourceId("attendance.manual", null, ApiResponse.ok(record)));
        assertEquals("33", resourceId("team.member.role", new Object[]{33L, 44L}, ApiResponse.ok()));
    }

    @Test
    void libraryUsesFileIdExceptForBatchChanges() {
        Object[] args = {"mine", "file-id", "private-title"};
        assertEquals("file-id", resourceId("library.delete", args, null));
        assertEquals("new-id", resourceId("library.folder", args, ApiResponse.ok("new-id")));
        assertEquals("mine", resourceId("library.organize", args, null));
        assertEquals("mine", resourceId("library.tags", new Object[]{"mine", Map.of("changes", "private")}, null));
        assertNull(resourceId("library.upload", args, null));
    }
}
