package com.teampulse.module.library;

import com.teampulse.common.exception.BizException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class TagsTest {
    @Test void normalizesBeforeDeduplicationAndPreservesDisplayOrder(){
        String moons="🌙".repeat(24);
        var tags=Tags.validate(List.of(" ＃ Ｔｅａｍ ", "#team", "用户 调研", "TEAM",
            "Cafe\u0301", "Café", moons, "1\"A\\B"));
        assertEquals(List.of("Team","用户 调研","Café",moons,"1\"A\\B"),tags);
        assertEquals(tags,Tags.decode(Tags.encode(tags)));
        assertEquals(List.of(),Tags.validate(List.of()));
    }

    @Test void limitsApplyToDistinctLabelsAndNormalizedCodePoints(){
        List<String> tags=new ArrayList<>();
        for(int i=0;i<12;i++)tags.add("A"+i);
        tags.add("#a0");
        assertEquals(12,Tags.validate(tags).size());
        tags.add("new");
        assertThrows(BizException.class,()->Tags.validate(tags));
        assertThrows(BizException.class,()->Tags.validate(List.of("🌙".repeat(25))));
        assertThrows(BizException.class,()->Tags.validate(List.of("ﬃ".repeat(9))));
    }

    @Test void rejectsInvalidValuesWithoutSilentlySplittingOrTrimmingControls(){
        for(String value:List.of("","  ","#","##foo","a＃b","a,b","甲，乙","甲、乙","甲；乙","a|b",
                "\ttext","text\n","a\u0000b","x\u2028","a\uD800")){
            assertThrows(BizException.class,()->Tags.validate(List.of(value)));
        }
        assertThrows(BizException.class,()->Tags.validate(null));
        assertThrows(BizException.class,()->Tags.validate(Arrays.asList("ok",null)));
        assertThrows(BizException.class,()->Tags.validate(List.of(42)));
    }
}
