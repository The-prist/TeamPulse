package com.teampulse.module.worklog.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.teampulse.module.worklog.entity.Worklog;
import org.apache.ibatis.annotations.Mapper;

@Mapper
public interface WorklogMapper extends BaseMapper<Worklog> {
}
