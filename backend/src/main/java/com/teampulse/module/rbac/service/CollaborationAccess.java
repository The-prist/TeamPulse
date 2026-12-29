package com.teampulse.module.rbac.service;

import com.baomidou.mybatisplus.core.conditions.query.LambdaQueryWrapper;
import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.teampulse.common.exception.BizException;
import com.teampulse.common.exception.ErrorCode;
import com.teampulse.module.kanban.entity.Kanban;
import com.teampulse.module.kanban.entity.KanbanItem;
import com.teampulse.module.kanban.mapper.KanbanItemMapper;
import com.teampulse.module.kanban.mapper.KanbanMapper;
import com.teampulse.module.schedule.entity.Schedule;
import com.teampulse.module.schedule.mapper.ScheduleMapper;
import com.teampulse.module.team.entity.Team;
import com.teampulse.module.team.mapper.TeamMapper;
import com.teampulse.module.worklog.entity.Worklog;
import com.teampulse.module.worklog.mapper.WorklogMapper;
import com.teampulse.security.Perms;
import com.teampulse.security.SecurityUtils;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.HashSet;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;

/**
 * 详情页、评论和新建关联使用当前的协作关系。个人列表仍按人员范围查询。
 * 从团队看板打开日程时，即使卡片来源不在个人列表里，也应当可以阅读。
 */
@Service
@RequiredArgsConstructor
public class CollaborationAccess {
    private final DataScopeService scopes;
    private final KanbanMapper boards;
    private final KanbanItemMapper items;
    private final TeamMapper teams;
    private final ScheduleMapper schedules;
    private final WorklogMapper worklogs;

    private static final String JOINED =
            "team_id IN (SELECT team_id FROM team_member WHERE user_id = {0} AND status = 'active')";

    public LambdaQueryWrapper<Kanban> visibleBoards() {
        var wrapper = Wrappers.<Kanban>lambdaQuery();
        var scope = scopes.current();
        if (!scope.isUnrestricted()) {
            Long me = SecurityUtils.currentUserId();
            wrapper.and(q -> {
                q.eq(Kanban::getCreatorId, me).or().apply(JOINED, me);
                if (scope.departmentId() != null) {
                    q.or().apply("team_id IN (SELECT team_id FROM team WHERE deleted = 0 AND department_id = {0})",
                            scope.departmentId());
                }
            });
        }
        return wrapper;
    }

    private LambdaQueryWrapper<Team> visibleTeams() {
        var scope = scopes.current();
        Long me = SecurityUtils.currentUserId();
        var query = Wrappers.<Team>lambdaQuery();
        if (!scope.isUnrestricted()) {
            query.and(q -> {
                q.eq(Team::getCreatorId, me).or().apply(JOINED, me);
                if (scope.departmentId() != null) q.or().eq(Team::getDepartmentId, scope.departmentId());
            });
        }
        return query;
    }

    public Map<Long, String> teamNames(Set<Long> ids) {
        if (ids.isEmpty()) return Map.of();
        return teams.selectList(visibleTeams().in(Team::getTeamId, ids)
                .select(Team::getTeamId, Team::getTeamName)).stream()
                .collect(Collectors.toMap(Team::getTeamId, Team::getTeamName));
    }

    public Team team(Long id) {
        Team team = teams.selectOne(visibleTeams().eq(Team::getTeamId, id));
        if (team == null) throw BizException.of(ErrorCode.NOT_FOUND, "团队不存在或已无法访问");
        return team;
    }

    // 作为成员查看指定团队共享的内容，不能仅因同部门而查看外部门作者的个人内容。
    private boolean joined(Long id) {
        return id != null && teams.exists(Wrappers.<Team>lambdaQuery()
                .eq(Team::getTeamId, id).apply(JOINED, SecurityUtils.currentUserId()));
    }

    private boolean sharedSchedule(Schedule row) {
        return joined(row.getTeamId()) || boards.exists(visibleBoards().apply(
                "kanban_id IN (SELECT kanban_id FROM kanban_item WHERE schedule_id = {0})", row.getScheduleId()));
    }

    /** 保留历史关联编号，仅批量补齐当前仍可访问的标题，避免逐条请求。 */
    public Map<Long, String> scheduleTitles(Set<Long> ids) {
        if (ids.isEmpty()) return Map.of();
        var scope = scopes.current();
        var query = Wrappers.<Schedule>lambdaQuery().in(Schedule::getScheduleId, ids)
                .select(Schedule::getScheduleId, Schedule::getTitle);
        if (!scope.isUnrestricted()) {
            query.and(q -> q.in(Schedule::getCreatorId, scope.userIds())
                    .or().apply("team_id IN (SELECT m.team_id FROM team_member m JOIN team t ON t.team_id = m.team_id "
                            + "WHERE t.deleted = 0 AND m.status = 'active' AND m.user_id = {0})", SecurityUtils.currentUserId()));
        }
        var result = schedules.selectList(query).stream().collect(Collectors.toMap(Schedule::getScheduleId, Schedule::getTitle));
        if (scope.isUnrestricted() || result.size() == ids.size()) return result;
        var missing = new HashSet<>(ids);
        missing.removeAll(result.keySet());
        var cards = items.selectList(Wrappers.<KanbanItem>lambdaQuery()
                .in(KanbanItem::getScheduleId, missing).select(KanbanItem::getKanbanId, KanbanItem::getScheduleId));
        if (!cards.isEmpty()) {
            var boardIds = cards.stream().map(KanbanItem::getKanbanId).collect(Collectors.toSet());
            var allowed = boards.selectList(visibleBoards().in(Kanban::getKanbanId, boardIds)
                    .select(Kanban::getKanbanId)).stream().map(Kanban::getKanbanId).collect(Collectors.toSet());
            var linked = cards.stream().filter(c -> allowed.contains(c.getKanbanId()))
                    .map(KanbanItem::getScheduleId).collect(Collectors.toSet());
            if (!linked.isEmpty()) schedules.selectList(Wrappers.<Schedule>lambdaQuery()
                    .in(Schedule::getScheduleId, linked).select(Schedule::getScheduleId, Schedule::getTitle))
                    .forEach(row -> result.put(row.getScheduleId(), row.getTitle()));
        }
        return result;
    }

    public Schedule schedule(Long id) {
        Schedule row = schedules.selectById(id);
        if (row == null || !(scopes.current().includes(row.getCreatorId()) || sharedSchedule(row))) {
            throw BizException.of(ErrorCode.NOT_FOUND, "日程不存在或已无法访问");
        }
        return row;
    }

    public boolean canEdit(Schedule row) {
        return Objects.equals(SecurityUtils.currentUserId(), row.getCreatorId())
                || (SecurityUtils.hasPermission(Perms.SCHEDULE_MANAGE) && scopes.current().includes(row.getCreatorId()));
    }

    public boolean canChangeStatus(Schedule row) {
        return canEdit(row) || (!"auditor".equals(SecurityUtils.currentRole())
                && SecurityUtils.hasPermission(Perms.KANBAN_VIEW) && sharedSchedule(row));
    }

    public Worklog worklog(Long id) {
        Worklog row = worklogs.selectById(id);
        if (row == null || !(scopes.current().includes(row.getCreatorId()) || joined(row.getRelatedTeamId()))) {
            throw BizException.of(ErrorCode.NOT_FOUND, "工作日志不存在或已无法访问");
        }
        return row;
    }

    public void requireCommentTarget(String type, Long id) {
        if ("schedule".equals(type)) schedule(id);
        else if ("worklog".equals(type)) worklog(id);
        else throw BizException.of(ErrorCode.BAD_REQUEST, "评论对象类型无效");
    }
}
