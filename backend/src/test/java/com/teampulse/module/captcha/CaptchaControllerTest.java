package com.teampulse.module.captcha;

import com.teampulse.common.exception.ErrorCode;
import com.teampulse.common.exception.GlobalExceptionHandler;
import com.teampulse.module.captcha.controller.CaptchaController;
import com.teampulse.module.captcha.service.CaptchaService;
import io.micrometer.core.instrument.simple.SimpleMeterRegistry;
import org.junit.jupiter.api.Test;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static org.mockito.Mockito.*;
import static org.springframework.http.MediaType.APPLICATION_JSON;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/** Only tests the public HTTP contract. The challenge provider is a test double. */
class CaptchaControllerTest {
    private static final String VERIFY = "/api/v1/public/captcha/verify";
    private final CaptchaService provider = mock(CaptchaService.class);
    private final MockMvc mvc = MockMvcBuilders.standaloneSetup(new CaptchaController(provider))
            .setControllerAdvice(new GlobalExceptionHandler(new SimpleMeterRegistry())).build();

    @Test
    void returnsOnlyTheTicketFromAnAcceptedSubmission() throws Exception {
        when(provider.verify("fixture", 17)).thenReturn("fixture-ticket");
        mvc.perform(post(VERIFY).contentType(APPLICATION_JSON)
                .content("{\"token\":\"fixture\",\"offset\":17}"))
                .andExpect(status().isOk()).andExpect(jsonPath("$.code").value(0))
                .andExpect(jsonPath("$.data.ticket").value("fixture-ticket"))
                .andExpect(jsonPath("$.data.length()").value(1));
        verify(provider).verify("fixture", 17);
    }

    @Test
    void rejectedSubmissionCannotReturnATicket() throws Exception {
        mvc.perform(post(VERIFY).contentType(APPLICATION_JSON)
                .content("{\"token\":\"expired\",\"offset\":9}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value(ErrorCode.CAPTCHA_INVALID.getCode()))
                .andExpect(jsonPath("$.data").doesNotExist());
        verify(provider).verify("expired", 9);
    }

    @Test
    void missingFieldsAreRejectedBeforeVerification() throws Exception {
        for (String body : new String[]{"{}", "{\"token\":\"fixture\"}", "{\"offset\":3}"}) {
            mvc.perform(post(VERIFY).contentType(APPLICATION_JSON).content(body))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value(ErrorCode.BAD_REQUEST.getCode()));
        }
        verifyNoInteractions(provider);
    }
}
