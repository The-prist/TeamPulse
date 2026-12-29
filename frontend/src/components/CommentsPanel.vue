<!--
  评论面板组件：
  - 展示与指定业务对象（mode: 'worklog' | 'schedule'）相关的评论树（含子回复）
  - 支持新增评论、针对评论的回复、删除评论
  - 关键接口：
      GET    /comment/tree?relatedType=&relatedId=  加载两级评论树
      POST   /comment                               新增评论/回复
      DELETE /comment/{id}                          删除评论
  - 注：评论人一律由后端从 JWT 取，前端不再传 creatorId
-->
<template>
  <div class="comments">
    <div class="comments-header">
      <span>评论</span>
      <el-tag v-if="!loading && !loadError" size="small">{{ totalCommentCount }}</el-tag>
    </div>
    <el-alert v-if="loadError" type="error" :title="loadError" :closable="false">
      <el-button link type="primary" @click="load">重新加载</el-button>
    </el-alert>
    <el-empty v-else-if="!loading && list.length===0" description="暂无评论" />
    <el-skeleton v-else-if="loading" :rows="3" animated />
    <div v-else class="comments-list">
      <div v-for="comment in list" :key="comment.commentId" class="comment-item">
        <el-card class="comment-card">
          <div class="comment-header">
            <div class="comment-meta">
              <span class="comment-author">{{ comment.nickname || comment.creatorId }}</span>
              <span class="comment-time">{{ formatTime(comment.createTime) }}</span>
            </div>
            <div v-if="!readOnly" class="comment-actions">
              <el-button
                text type="primary"
                size="small"
                @click="showReplyForm(comment.commentId)"
                :icon="ChatDotRound"
              >
                回复
              </el-button>
              <el-popconfirm 
                v-if="canDelete(comment)" title="确认删除这条评论吗？"
                @confirm="deleteComment(comment.commentId)"
              >
                <template #reference>
                  <el-button 
                    text type="danger"
                    size="small"
                    :loading="deleting === comment.commentId"
                  >
                    删除
                  </el-button>
                </template>
              </el-popconfirm>
            </div>
          </div>
          <div class="comment-content">{{ filterSensitiveWords(comment.content) }}</div>
          
          <!-- 回复表单 -->
          <div v-if="replyingTo === comment.commentId" class="reply-form">
            <el-input
              v-model="replyContent"
              :readonly="posting"
              type="textarea"
              :rows="2"
              :aria-label="`回复 ${comment.nickname || comment.creatorId}`"
              :placeholder="`回复 ${comment.nickname || comment.creatorId}...`"
            />
            <div class="reply-actions">
              <el-button size="small" :disabled="posting" @click="cancelReply">取消</el-button>
              <el-button 
                type="primary" 
                size="small" 
                :loading="posting" 
                @click="submitReply(comment.commentId)"
              >
                回复
              </el-button>
            </div>
          </div>
          
          <!-- 子回复列表 -->
          <div v-if="comment.replies && comment.replies.length > 0" class="replies-list">
            <div v-for="reply in comment.replies" :key="reply.commentId" class="reply-item">
              <div class="reply-header">
                <div class="reply-meta">
                  <span class="reply-author">{{ reply.nickname || reply.creatorId }}</span>
                  <span class="reply-time">{{ formatTime(reply.createTime) }}</span>
                </div>
                <div v-if="canDelete(reply)" class="reply-actions">
                  <el-popconfirm 
                    title="确认删除这条回复吗？" 
                    @confirm="deleteComment(reply.commentId)"
                  >
                    <template #reference>
                      <el-button 
                        text type="danger"
                        size="small"
                        :loading="deleting === reply.commentId"
                      >
                        删除
                      </el-button>
                    </template>
                  </el-popconfirm>
                </div>
              </div>
              <div class="reply-content">{{ filterSensitiveWords(reply.content) }}</div>
            </div>
          </div>
        </el-card>
      </div>
    </div>

    <el-alert v-if="orphanReply" title="原评论已不可用，回复草稿已保留" type="warning" :closable="false">
      <p>可以复制草稿，或转到下方编辑框作为新评论。转换后仍需手动发表。</p>
      <el-button link type="primary" :disabled="!!content" @click="restoreReply">转为新评论草稿</el-button>
      <el-button link @click="cancelReply">放弃回复</el-button>
    </el-alert>
    <el-input v-if="(loadError || orphanReply) && replyContent" :model-value="replyContent" type="textarea" readonly aria-label="未提交的回复草稿" />
    <!-- 新建评论表单 -->
    <div v-if="!readOnly" class="composer">
      <el-input
        v-model="content"
        :readonly="!!loadError || posting"
        type="textarea"
        :rows="3"
        aria-label="新评论"
        :placeholder="mode === 'schedule' ? '对此日程发表评论...' : '写下你的评论...'"
      />
      <div style="text-align:right;margin-top:8px">
        <el-button type="primary" size="small" :disabled="loading || !!loadError" :loading="posting" @click="submit">发表评论</el-button>
      </div>
    </div>
  </div>
</template>

<script setup>
// 组件脚本：定义属性、状态与方法
import { ref, watch, onMounted, computed } from 'vue'
import { filterSensitiveWords } from '@/utils/sensitive'
import { noLongerAvailable } from '@/utils/listHistory'
import { commentApi } from '@/api'
import { ElMessage } from 'element-plus'
import { ChatDotRound } from '@element-plus/icons-vue'

// 组件入参：
// - mode：评论关联的业务类型
// - relatedId：关联业务主键
const props = defineProps({
  readOnly: Boolean,
  mode: { type: String, default: 'worklog' }, // 'worklog' | 'schedule'
  relatedId: { type: [String, Number], required: true }
})

const canDelete = comment => !props.readOnly && comment.canDelete
const loadError = ref('')
function failed(error) {
  if (!noLongerAvailable(error)) return false
  list.value = []
  loadError.value = '评论对象已失效或无法访问。请复制需要保留的草稿，返回列表查看最新内容。'
  return true
}
const list = ref([])
const loading = ref(false)
const content = ref('')
const posting = ref(false)
const replyingTo = ref(null)
const replyContent = ref('')
const deleting = ref(null)
const orphanReply = computed(() => !loading.value && !loadError.value && replyingTo.value != null &&
  !!replyContent.value && !list.value.some(item => item.commentId === replyingTo.value))
function restoreReply() {
  if (!orphanReply.value || content.value) return
  content.value = replyContent.value
  cancelReply()
}

// 计算总评论数（包括回复）
const totalCommentCount = computed(() => {
  let count = list.value.length
  list.value.forEach(comment => {
    if (comment.replies && comment.replies.length > 0) {
      count += comment.replies.length
    }
  })
  return count
})

function formatTime(t){ if(!t) return ''; return new Date(t).toLocaleString('zh-CN') }

// 新接口返回的是 CommentVO（子回复在 children、昵称在 creatorName），
// 这里统一映射成模板沿用的 nickname / replies 字段，避免改动整块模板
function normalizeComment(c) {
  return {
    ...c,
    nickname: c.creatorName || c.nickname,
    replies: (c.children || []).map(normalizeComment)
  }
}

// 加载评论树
let sequence = 0
async function load(){
  const request = ++sequence
  loadError.value = ''
  loading.value = true
  try {
    // GET /comment/tree?relatedType=&relatedId= 一次返回两级评论
    const data = await commentApi.tree({
      relatedType: props.mode,
      relatedId: Number(props.relatedId)
    }, {silent:true})
    if (request !== sequence) return
    list.value = (Array.isArray(data) ? data : []).map(normalizeComment)
  } catch(e) {
    if (request === sequence && !failed(e)) loadError.value = '评论加载失败'
  } finally {
    if (request === sequence) loading.value = false
  }
}

// 发表新评论
async function submit(){
  if (posting.value || props.readOnly || loading.value || loadError.value) return
  if (!content.value.trim()) return ElMessage.warning('请输入内容')
  posting.value = true
  try {
    // POST /comment：relatedType + relatedId + content，评论人由后端从 JWT 取
    await commentApi.add({
      content: content.value,
      relatedType: props.mode,
      relatedId: Number(props.relatedId)
    })
    content.value = ''
    ElMessage.success('已发表')
    await load()
  } catch(e) {
    failed(e)
  } finally {
    posting.value = false
  }
}

// 显示回复表单
function showReplyForm(commentId) {
  if (props.readOnly || posting.value || replyingTo.value === commentId) return
  if (replyContent.value) return ElMessage.warning('请先处理已有的回复草稿')
  replyingTo.value = commentId
  replyContent.value = ''
}

// 取消回复
function cancelReply() {
  replyingTo.value = null
  replyContent.value = ''
}

// 提交回复
async function submitReply(parentCommentId) {
  if (posting.value || props.readOnly || loading.value || loadError.value) return
  if (!replyContent.value.trim()) return ElMessage.warning('请输入回复内容')
  posting.value = true
  try {
    // 回复复用同一个新增接口，replyTo 指向父评论
    await commentApi.add({
      content: replyContent.value,
      relatedType: props.mode,
      relatedId: Number(props.relatedId),
      replyTo: parentCommentId
    })
    cancelReply()
    ElMessage.success('回复成功')
    await load()
  } catch(e) {
    failed(e)
  } finally {
    posting.value = false
  }
}

// 删除评论
async function deleteComment(commentId) {
  if (deleting.value || props.readOnly) return
  deleting.value = commentId
  try {
    // DELETE /comment/{id}
    await commentApi.remove(commentId)
    ElMessage.success('删除成功')
    await load()
  } catch(e) {
    // 由拦截器显示原因，留在本页重试。
  } finally {
    deleting.value = null
  }
}

// 监听入参变化并初始化加载
watch(() => [props.mode, props.relatedId], () => {
  content.value = ''
  cancelReply()
  list.value = []
  load()
})
onMounted(load)
</script>

<style scoped>
.comments-header { 
  display: flex; 
  align-items: center; 
  gap: 8px; 
  margin-bottom: 16px; 
}

.comments-list {
  margin-bottom: 16px;
}

.comment-item {
  margin-bottom: 16px;
}

.comment-card {
  border-radius: 8px;
}

.comment-header, .reply-header {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.comment-meta, .reply-meta {
  display: flex;
  min-width: 0;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 12px;
}

.comment-author, .reply-author {
  color: var(--tp-ink);
  font-weight: 600;
  overflow-wrap: anywhere;
}

.comment-time, .reply-time {
  color: var(--tp-muted);
  font-size: 12px;
  white-space: nowrap;
}

.comment-actions, .reply-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  margin-inline-start: auto;
}

.comments .el-button + .el-button { margin-left: 0; }
.comments .el-button { min-height: 32px; }

.comment-content, .reply-content {
  white-space: pre-wrap;
  line-height: 1.6;
  color: var(--tp-ink);
  overflow-wrap: anywhere;
}

.reply-form {
  margin-top: 12px;
  padding: 12px;
  background-color: var(--tp-bg-subtle);
  border-radius: 6px;
}

.reply-form .reply-actions {
  margin-top: 8px;
}

.replies-list {
  margin-top: 12px;
  padding-left: 16px;
  border-left: 2px solid var(--tp-line);
}

.reply-item {
  padding: 8px 0;
  border-bottom: 1px solid var(--tp-line);
}

.reply-item:last-child {
  border-bottom: none;
}

.reply-author {
  color: var(--tp-accent);
  font-size: 14px;
}

.reply-content {
  font-size: 14px;
}

.composer { 
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid var(--tp-line);
}

@media (max-width: 520px) {
  .comment-card :deep(.el-card__body) { padding: 12px; }
  .replies-list { padding-left: 10px; }
  .reply-form { padding: 8px; }
  .comments .el-button { min-height: 36px; }
}
</style>
