package com.teampulse.module.library;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.text.Normalizer;
import java.util.*;
import java.util.regex.Pattern;
import static com.teampulse.module.library.TextIndex.invalid;

/** 上传、编辑和检索共用标签的规范化规则，展示时保留第一次输入的大小写。 */
final class Tags {
    private static final ObjectMapper JSON=new ObjectMapper();
    private static final Pattern CONTROL=Pattern.compile("[\\p{Cc}\\p{Cs}\\p{Zl}\\p{Zp}]");
    private static final Pattern DELIMITER=Pattern.compile("[#,;、|]");

    private Tags(){}

    static String normalize(String value){
        return Normalizer.normalize(value,Normalizer.Form.NFKC).strip();
    }

    static List<String> validate(List<?> input){
        if(input==null)throw invalid("请提供标签列表");
        List<String> result=new ArrayList<>();
        for(Object value:input){
            if(!(value instanceof String raw))throw invalid("标签必须是文本");
            // 先检查控制符，避免首尾换行或制表符被 strip 静默丢弃。
            if(CONTROL.matcher(raw).find())throw invalid("标签不能含控制字符");
            String tag=normalize(raw);
            if(tag.startsWith("#"))tag=tag.substring(1).strip();
            if(tag.isEmpty()||tag.codePointCount(0,tag.length())>24)throw invalid("标签长度应为 1 至 24 个字符");
            if(DELIMITER.matcher(tag).find())throw invalid("标签不能含井号或分隔符");
            if(result.stream().noneMatch(tag::equalsIgnoreCase))result.add(tag);
            if(result.size()>12)throw invalid("每份文件最多可设置 12 个标签");
        }
        return List.copyOf(result);
    }

    static String encode(List<String> tags){
        try{return JSON.writeValueAsString(tags);}
        catch(JsonProcessingException e){throw new IllegalStateException("无法保存标签",e);}
    }

    static List<String> decode(String json){
        try{return List.of(JSON.readValue(json,String[].class));}
        catch(JsonProcessingException e){throw new IllegalStateException("无法读取标签",e);}
    }
}
