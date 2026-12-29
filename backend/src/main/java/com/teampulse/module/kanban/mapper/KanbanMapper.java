package com.teampulse.module.kanban.mapper;

import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.teampulse.module.kanban.entity.Kanban;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;

import java.util.List;

@Mapper
public interface KanbanMapper extends BaseMapper<Kanban> {

    /** 一次查询返回本人创建或加入的看板和卡片总数，不逐个请求看板详情。 */
    @Select("""
            SELECT k.*, (SELECT COUNT(*) FROM kanban_item i WHERE i.kanban_id = k.kanban_id) AS task_count
            FROM kanban k
            WHERE k.deleted = 0 AND (k.creator_id = #{userId} OR EXISTS (
                SELECT 1 FROM team_member m
                WHERE m.team_id = k.team_id AND m.user_id = #{userId} AND m.status = 'active'
            ))
            ORDER BY k.kanban_id DESC
            """)
    List<Kanban> selectMine(@Param("userId") Long userId);

    /** 团队是否存在（逻辑删除的团队视为不存在，避免看板挂到已解散团队上） */
    @Select("SELECT COUNT(1) FROM `team` WHERE team_id = #{teamId} AND deleted = 0")
    int countTeam(@Param("teamId") Long teamId);
}
